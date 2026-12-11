import { createHash } from 'node:crypto'
import { buildPayload, sendNotification } from './notifier.js'

function normalizeContent(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

function hashContent(content) {
  return createHash('sha256').update(content).digest('hex')
}

function matchesKeywords(config, content) {
  const include = config.includeKeywords || []
  const exclude = config.excludeKeywords || []
  const lower = content.toLocaleLowerCase()
  if (exclude.some((word) => word && lower.includes(word.toLocaleLowerCase()))) return false
  if (!include.length) return true
  if (config.matchMode === 'all') return include.every((word) => lower.includes(word.toLocaleLowerCase()))
  return include.some((word) => lower.includes(word.toLocaleLowerCase()))
}

export function normalizeSnapshot(input) {
  const installationId = String(input.installationId || '').trim()
  const clientTaskId = String(input.clientTaskId || input.tabId || '').trim()
  const tabId = String(input.tabId || '').trim()
  const url = String(input.url || '').trim()
  const title = String(input.title || '').trim()
  const content = normalizeContent(input.content)

  if (!installationId) throw new Error('缺少插件安装标识')
  if (!tabId) throw new Error('缺少标签页标识')
  if (!url) throw new Error('缺少页面地址')
  if (!content) throw new Error('页面内容为空')

  let parsedUrl
  try {
    parsedUrl = new URL(url)
  } catch {
    throw new Error('页面地址格式不正确')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('仅支持监控 HTTP 或 HTTPS 页面')

  return {
    installationId,
    clientTaskId,
    tabId,
    url: parsedUrl.toString(),
    title: title || parsedUrl.hostname,
    content,
    hash: hashContent(content),
    selector: String(input.selector || '').trim(),
    selectorType: input.selectorType === 'xpath' ? 'xpath' : 'css',
    includeKeywords: Array.isArray(input.includeKeywords)
      ? input.includeKeywords.map(String).map((item) => item.trim()).filter(Boolean)
      : [],
    excludeKeywords: Array.isArray(input.excludeKeywords)
      ? input.excludeKeywords.map(String).map((item) => item.trim()).filter(Boolean)
      : [],
    matchMode: input.matchMode === 'all' ? 'all' : 'any',
    notifyOnInitial: Boolean(input.notifyOnInitial),
    resetBaseline: Boolean(input.resetBaseline),
    capturedAt: new Date().toISOString(),
  }
}

export async function processSnapshot(store, input, { fetchImpl = fetch } = {}) {
  const snapshot = normalizeSnapshot(input)
  const state = store.snapshot()
  const browserTask = state.browserTasks.find((task) => (
    task.installationId === snapshot.installationId && task.clientTaskId === snapshot.clientTaskId
  ))
  const effectiveConfig = browserTask || snapshot
  const existing = state.browserSnapshots.find((item) => (
    item.installationId === snapshot.installationId && item.clientTaskId === snapshot.clientTaskId
  ))
  const firstRun = !existing || snapshot.resetBaseline
  const changed = Boolean(existing && !snapshot.resetBaseline && existing.hash !== snapshot.hash)
  const shouldNotify = Boolean(
    effectiveConfig.enabled !== false
    && (changed || (firstRun && effectiveConfig.notifyOnInitial))
    && matchesKeywords(effectiveConfig, snapshot.content),
  )

  await store.update((draft) => {
    const index = draft.browserSnapshots.findIndex((item) => (
      item.installationId === snapshot.installationId && item.clientTaskId === snapshot.clientTaskId
    ))
    const record = {
      ...snapshot,
      browserTaskId: browserTask?.id || '',
      content: snapshot.content.slice(0, 20_000),
      firstSeenAt: index >= 0 ? draft.browserSnapshots[index].firstSeenAt : snapshot.capturedAt,
      lastChangedAt: changed ? snapshot.capturedAt : (index >= 0 ? draft.browserSnapshots[index].lastChangedAt : ''),
    }
    if (index >= 0) draft.browserSnapshots[index] = record
    else draft.browserSnapshots.push(record)
    draft.browserSnapshots = draft.browserSnapshots.slice(-500)
    if (browserTask) {
      const task = draft.browserTasks.find((item) => item.id === browserTask.id)
      if (task) {
        task.lastSeenAt = snapshot.capturedAt
        task.lastCheckedAt = snapshot.capturedAt
        task.lastChangedAt = changed ? snapshot.capturedAt : task.lastChangedAt
        task.lastError = ''
        task.status = 'online'
      }
    }
  })

  let deliveries = []
  if (shouldNotify) {
    const channels = state.channels.filter((channel) => {
      if (!channel.enabled) return false
      if (!effectiveConfig.channelIds?.length) return true
      return effectiveConfig.channelIds.includes(channel.id)
    })
    const excerpt = snapshot.content.slice(0, 600)
    const text = [
      `浏览器页面「${snapshot.title}」检测到内容变化`,
      `页面：${snapshot.url}`,
      `时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
      '',
      excerpt,
    ].join('\n')
    const payload = buildPayload({
      event: 'browser_content_changed',
      title: `网页更新：${snapshot.title}`,
      text,
      task: { id: `${snapshot.installationId}:${snapshot.clientTaskId}`, name: snapshot.title, url: snapshot.url },
      content: excerpt,
    })
    for (const channel of channels) {
      try {
        const delivery = await sendNotification(channel, payload, fetchImpl)
        deliveries.push({ channelId: channel.id, channelName: channel.name, ok: true, ...delivery })
      } catch (error) {
        deliveries.push({ channelId: channel.id, channelName: channel.name, ok: false, error: error.message })
      }
    }
  }

  if (changed) {
    await store.addEvent({
      type: 'browser_changed',
      taskName: snapshot.title,
      message: `浏览器插件检测到页面内容变化：${snapshot.url}`,
      deliveries,
    })
  }

  return { ok: true, firstRun, changed, shouldNotify, deliveries }
}
