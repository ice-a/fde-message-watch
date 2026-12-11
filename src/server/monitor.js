import { createHash } from 'node:crypto'
import * as cheerio from 'cheerio'
import { DOMParser } from '@xmldom/xmldom'
import xpath from 'xpath'
import { buildPayload, sendNotification } from './notifier.js'

function normalizeText(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

function hashContent(content) {
  return createHash('sha256').update(content).digest('hex')
}

function matchesKeywords(task, content) {
  const includes = task.includeKeywords || []
  const excludes = task.excludeKeywords || []
  const lower = content.toLocaleLowerCase()

  if (excludes.some((word) => word && lower.includes(word.toLocaleLowerCase()))) return false
  if (!includes.length) return true

  if (task.matchMode === 'all') {
    return includes.every((word) => lower.includes(word.toLocaleLowerCase()))
  }
  return includes.some((word) => lower.includes(word.toLocaleLowerCase()))
}

async function readLimitedBody(response, maxBytes) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new Error(`响应超过 ${maxBytes} 字节限制`)
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))))
}

export async function fetchPage(url, { timeoutMs = 15000, maxResponseBytes = 3_000_000, headers = {}, fetchImpl = fetch } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'FDE-Message-Watch/1.0 (+self-hosted webpage monitor)',
        accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
        ...headers,
      },
    })
    if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`)
    const contentType = response.headers.get('content-type') || ''
    const body = await readLimitedBody(response, maxResponseBytes)
    return { body, contentType, finalUrl: response.url || url }
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`请求超时（${timeoutMs}ms）`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function extractContent(body, contentType, selector = '', selectorType = 'css') {
  if (contentType.includes('json')) return normalizeText(body)

  let root
  let $
  if (selectorType === 'xpath') {
    if (!selector) throw new Error('XPath 不能为空')
    const xml = cheerio.load(body, { xmlMode: true }).xml()
    const document = new DOMParser().parseFromString(xml, 'text/xml')
    let selected
    try {
      selected = xpath.select(selector, document)
    } catch (error) {
      throw new Error(`XPath 表达式无效：${error.message}`)
    }
    const nodes = Array.isArray(selected) ? selected : [selected]
    if (!nodes.length || nodes.every((node) => node == null)) throw new Error(`XPath 未匹配到内容：${selector}`)
    const selectedHtml = nodes.map((node) => node.toString?.() || String(node)).join('')
    $ = cheerio.load(`<root>${selectedHtml}</root>`, { xmlMode: true })
    root = $.root()
  } else {
    $ = cheerio.load(body)
    $('script, style, noscript, template, svg').remove()
    root = selector ? $(selector) : $('body')
    if (selector && root.length === 0) throw new Error(`选择器未匹配到内容：${selector}`)
  }
  root.find('br').replaceWith('\n')
  root.find('p, div, li, article, section, header, footer, h1, h2, h3, h4, h5, h6, tr').each((_index, element) => {
    $(element).append('\n')
  })
  return normalizeText(root.text())
}

export async function checkTask(task, options = {}) {
  const startedAt = Date.now()
  try {
    const fetched = await fetchPage(task.url, {
      timeoutMs: task.timeoutMs || options.defaultTimeoutMs,
      maxResponseBytes: options.maxResponseBytes,
      headers: task.requestHeaders,
      fetchImpl: options.fetchImpl,
    })
    const content = extractContent(fetched.body, fetched.contentType, task.selector, task.selectorType)
    if (!content) throw new Error('页面中没有提取到可监控内容')
    const currentHash = hashContent(content)
    const changed = Boolean(task.lastHash && task.lastHash !== currentHash)
    const firstRun = !task.lastHash
    const shouldNotify = Boolean((changed || (firstRun && task.notifyOnInitial)) && matchesKeywords(task, content))

    return {
      ok: true,
      changed,
      firstRun,
      shouldNotify,
      content,
      hash: currentHash,
      durationMs: Date.now() - startedAt,
      finalUrl: fetched.finalUrl,
    }
  } catch (error) {
    return {
      ok: false,
      changed: false,
      firstRun: !task.lastHash,
      shouldNotify: false,
      error: error.message || String(error),
      durationMs: Date.now() - startedAt,
    }
  }
}

export async function notifyTaskChange(task, result, channels, fetchImpl = fetch) {
  const excerpt = result.content.slice(0, 600)
  const text = [
    `网页「${task.name}」检测到内容变化`,
    `页面：${task.url}`,
    `时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
    '',
    excerpt,
  ].join('\n')

  const deliveries = []
  for (const channel of channels) {
    const payload = buildPayload({
      event: 'content_changed',
      title: `网页更新：${task.name}`,
      text,
      task,
      content: excerpt,
    })
    try {
      const delivery = await sendNotification(channel, payload, fetchImpl)
      deliveries.push({ channelId: channel.id, channelName: channel.name, ok: true, ...delivery })
    } catch (error) {
      deliveries.push({ channelId: channel.id, channelName: channel.name, ok: false, error: error.message })
    }
  }
  return deliveries
}

export async function notifyTaskError(task, errorMessage, channels, fetchImpl = fetch) {
  const text = [
    `网页「${task.name}」检测失败`,
    `页面：${task.url}`,
    `错误：${errorMessage}`,
    `时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
  ].join('\n')

  const deliveries = []
  for (const channel of channels) {
    const payload = buildPayload({
      event: 'check_failed',
      title: `网页检测失败：${task.name}`,
      text,
      task,
    })
    try {
      const delivery = await sendNotification(channel, payload, fetchImpl)
      deliveries.push({ channelId: channel.id, channelName: channel.name, ok: true, ...delivery })
    } catch (error) {
      deliveries.push({ channelId: channel.id, channelName: channel.name, ok: false, error: error.message })
    }
  }
  return deliveries
}
