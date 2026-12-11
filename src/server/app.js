import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeChannel, sendNotification, buildPayload } from './notifier.js'
import { checkTask } from './monitor.js'
import { processSnapshot } from './browser-snapshot.js'
import { registerBrowserTask, updateBrowserTask, deleteBrowserTask, getBrowserTaskSync } from './browser-tasks.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '../..')

function toArray(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  return String(value || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
}

function normalizeTask(input, defaults = {}) {
  const name = String(input.name || '').trim()
  const url = String(input.url || '').trim()
  if (!name) throw new Error('任务名称不能为空')
  if (!url) throw new Error('监控网址不能为空')

  let parsedUrl
  try {
    parsedUrl = new URL(url)
  } catch {
    throw new Error('监控网址格式不正确')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('监控网址仅支持 HTTP 或 HTTPS')

  const intervalSec = Number(input.intervalSec ?? defaults.defaultIntervalSec ?? 300)
  if (!Number.isFinite(intervalSec) || intervalSec < 30 || intervalSec > 86400) {
    throw new Error('检测间隔必须在 30 秒到 24 小时之间')
  }
  const timeoutMs = Number(input.timeoutMs ?? defaults.defaultTimeoutMs ?? 15000)
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new Error('超时时间必须在 1 秒到 2 分钟之间')
  }

  return {
    ...input,
    id: input.id || crypto.randomUUID(),
    name,
    url: parsedUrl.toString(),
    enabled: input.enabled !== false,
    intervalSec,
    timeoutMs,
    selector: String(input.selector || '').trim(),
    selectorType: input.selectorType === 'xpath' ? 'xpath' : 'css',
    matchMode: input.matchMode === 'all' ? 'all' : 'any',
    includeKeywords: toArray(input.includeKeywords),
    excludeKeywords: toArray(input.excludeKeywords),
    channelIds: toArray(input.channelIds),
    notifyOnError: input.notifyOnError !== false,
    notifyOnInitial: Boolean(input.notifyOnInitial),
    requestHeaders: input.requestHeaders && typeof input.requestHeaders === 'object' ? input.requestHeaders : {},
    updatedAt: new Date().toISOString(),
  }
}

function authMiddleware(adminToken) {
  if (!adminToken) return (_request, _response, next) => next()
  return (request, response, next) => {
    const token = request.get('authorization')?.replace(/^Bearer\s+/i, '') || request.get('x-admin-token')
    if (token !== adminToken) return response.status(401).json({ error: '访问令牌无效' })
    next()
  }
}

export function createApp({ store, scheduler, adminToken = '', fetchImpl = fetch }) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '256kb' }))

  app.get('/api/health', (_request, response) => {
    response.json({ ok: true, time: new Date().toISOString() })
  })

  app.use('/api', authMiddleware(adminToken))

  app.post('/api/browser/tasks', async (request, response, next) => {
    try {
      const task = await registerBrowserTask(store, request.body)
      response.status(201).json({ task })
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/browser/tasks/sync', (request, response) => {
    const installationId = String(request.query.installationId || '').trim()
    if (!installationId) return response.status(400).json({ error: '缺少插件安装标识' })
    response.json(getBrowserTaskSync(store.snapshot(), installationId))
  })

  app.put('/api/browser/tasks/:id', async (request, response, next) => {
    try {
      const task = await updateBrowserTask(store, request.params.id, request.body)
      response.json({ task })
    } catch (error) {
      next(error)
    }
  })

  app.delete('/api/browser/tasks/:id', async (request, response, next) => {
    try {
      await deleteBrowserTask(store, request.params.id)
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/browser/snapshot', async (request, response, next) => {
    try {
      const result = await processSnapshot(store, request.body, { fetchImpl })
      response.json(result)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/state', (_request, response) => {
    const state = store.snapshot()
    response.json({
      settings: state.settings,
      tasks: state.tasks,
      channels: state.channels,
      browserTasks: state.browserTasks,
      events: state.events.slice(0, 100),
    })
  })

  app.put('/api/settings', async (request, response, next) => {
    try {
      const allowed = ['defaultIntervalSec', 'defaultTimeoutMs', 'maxResponseBytes', 'concurrency']
      const settings = { ...store.snapshot().settings }
      for (const key of allowed) {
        if (request.body[key] !== undefined) settings[key] = Number(request.body[key])
      }
      if (settings.defaultIntervalSec < 30 || settings.defaultTimeoutSec > 86400) throw new Error('默认检测间隔无效')
      if (settings.defaultTimeoutMs < 1000 || settings.defaultTimeoutMs > 120000) throw new Error('默认超时时间无效')
      if (settings.maxResponseBytes < 10000 || settings.maxResponseBytes > 20_000_000) throw new Error('响应大小限制无效')
      if (settings.concurrency < 1 || settings.concurrency > 20) throw new Error('并发数必须在 1 到 20 之间')
      await store.update((state) => { state.settings = settings })
      response.json({ settings })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/tasks', async (request, response, next) => {
    try {
      const defaults = store.snapshot().settings
      const task = normalizeTask(request.body, defaults)
      task.createdAt = new Date().toISOString()
      task.status = 'pending'
      task.lastHash = ''
      task.lastContent = ''
      task.lastCheckedAt = ''
      task.lastChangedAt = ''
      task.lastError = ''
      task.lastDurationMs = 0
      task.consecutiveFailures = 0
      task.nextRunAt = new Date().toISOString()
      await store.update((state) => { state.tasks.push(task) })
      scheduler.runTask(task.id)
      response.status(201).json({ task })
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/tasks/:id', async (request, response, next) => {
    try {
      const current = store.snapshot().tasks.find((task) => task.id === request.params.id)
      if (!current) return response.status(404).json({ error: '任务不存在' })
      const defaults = store.snapshot().settings
      const task = normalizeTask({ ...current, ...request.body, id: current.id }, defaults)
      task.createdAt = current.createdAt
      task.lastHash = current.lastHash
      task.lastContent = current.lastContent
      task.lastCheckedAt = current.lastCheckedAt
      task.lastChangedAt = current.lastChangedAt
      task.lastError = current.lastError
      task.lastDurationMs = current.lastDurationMs
      task.consecutiveFailures = current.consecutiveFailures
      task.status = current.status
      task.nextRunAt = new Date().toISOString()
      await store.update((state) => {
        state.tasks = state.tasks.map((item) => item.id === task.id ? task : item)
      })
      response.json({ task })
    } catch (error) {
      next(error)
    }
  })

  app.delete('/api/tasks/:id', async (request, response, next) => {
    try {
      const exists = store.snapshot().tasks.some((task) => task.id === request.params.id)
      if (!exists) return response.status(404).json({ error: '任务不存在' })
      await store.update((state) => {
        state.tasks = state.tasks.filter((task) => task.id !== request.params.id)
      })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/tasks/:id/run', async (request, response, next) => {
    try {
      const task = store.snapshot().tasks.find((item) => item.id === request.params.id)
      if (!task) return response.status(404).json({ error: '任务不存在' })
      await scheduler.runTask(task.id)
      response.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/channels', async (request, response, next) => {
    try {
      const channel = normalizeChannel(request.body)
      await store.update((state) => { state.channels.push(channel) })
      response.status(201).json({ channel })
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/channels/:id', async (request, response, next) => {
    try {
      const current = store.snapshot().channels.find((channel) => channel.id === request.params.id)
      if (!current) return response.status(404).json({ error: '渠道不存在' })
      const channel = normalizeChannel({ ...current, ...request.body, id: current.id })
      channel.createdAt = current.createdAt
      await store.update((state) => {
        state.channels = state.channels.map((item) => item.id === channel.id ? channel : item)
      })
      response.json({ channel })
    } catch (error) {
      next(error)
    }
  })

  app.delete('/api/channels/:id', async (request, response, next) => {
    try {
      const exists = store.snapshot().channels.some((channel) => channel.id === request.params.id)
      if (!exists) return response.status(404).json({ error: '渠道不存在' })
      await store.update((state) => {
        state.channels = state.channels.filter((channel) => channel.id !== request.params.id)
        state.tasks.forEach((task) => {
          task.channelIds = task.channelIds.filter((id) => id !== request.params.id)
        })
      })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/channels/:id/test', async (request, response, next) => {
    try {
      const channel = store.snapshot().channels.find((item) => item.id === request.params.id)
      if (!channel) return response.status(404).json({ error: '渠道不存在' })
      const payload = buildPayload({
        event: 'test',
        title: '哨塔消息通道测试',
        text: '这是一条来自哨塔网页监控的成功测试消息。',
      })
      const delivery = await sendNotification(channel, payload, fetchImpl)
      await store.addEvent({
        type: 'channel_test',
        channelId: channel.id,
        channelName: channel.name,
        message: '测试消息已发送',
        deliveries: [delivery],
      })
      response.json({ ok: true, delivery })
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/tasks/:id/preview', async (request, response, next) => {
    try {
      const task = store.snapshot().tasks.find((item) => item.id === request.params.id)
      if (!task) return response.status(404).json({ error: '任务不存在' })
      const settings = store.snapshot().settings
      const result = await checkTask(task, {
        defaultTimeoutMs: settings.defaultTimeoutMs,
        maxResponseBytes: settings.maxResponseBytes,
        fetchImpl,
      })
      response.json(result)
    } catch (error) {
      next(error)
    }
  })

  app.use('/api', (_request, response) => response.status(404).json({ error: '接口不存在' }))

  const distDir = path.join(ROOT_DIR, 'dist')
  app.use(express.static(distDir, { index: false, maxAge: '1h' }))
  app.get(/.*/, (_request, response) => response.sendFile(path.join(distDir, 'index.html')))

  app.use((error, _request, response, _next) => {
    const status = /不存在/.test(error.message) ? 404 : 400
    response.status(status).json({ error: error.message || '请求失败' })
  })

  return app
}
