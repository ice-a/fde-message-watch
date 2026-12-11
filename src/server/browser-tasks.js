import { createHash } from 'node:crypto'

const MIN_INTERVAL_SEC = 30
const MAX_INTERVAL_SEC = 86400

function toArray(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  return String(value || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
}

function normalizeUrl(value) {
  const url = String(value || '').trim()
  if (!url) throw new Error('缺少页面地址')
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('页面地址格式不正确')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('仅支持监控 HTTP 或 HTTPS 页面')
  return parsed.toString()
}

export function normalizeBrowserTaskInput(input, { existing } = {}) {
  const installationId = String(input.installationId || '').trim()
  const clientTaskId = String(input.clientTaskId || '').trim()
  if (!installationId) throw new Error('缺少插件安装标识')
  if (!clientTaskId) throw new Error('缺少插件任务标识')

  const intervalSec = Number(input.intervalSec ?? existing?.intervalSec ?? 60)
  if (!Number.isFinite(intervalSec) || intervalSec < MIN_INTERVAL_SEC || intervalSec > MAX_INTERVAL_SEC) {
    throw new Error('刷新间隔必须在 30 秒到 24 小时之间')
  }

  return {
    clientTaskId,
    installationId,
    tabId: String(input.tabId ?? existing?.tabId ?? ''),
    url: normalizeUrl(input.url ?? existing?.url),
    title: String(input.title ?? existing?.title ?? '浏览器页面').trim() || '浏览器页面',
    enabled: input.enabled !== undefined ? input.enabled !== false : existing?.enabled !== false,
    intervalSec,
    selector: String(input.selector ?? existing?.selector ?? '').trim(),
    selectorType: (input.selectorType ?? existing?.selectorType) === 'xpath' ? 'xpath' : 'css',
    includeKeywords: toArray(input.includeKeywords ?? existing?.includeKeywords),
    excludeKeywords: toArray(input.excludeKeywords ?? existing?.excludeKeywords),
    matchMode: (input.matchMode ?? existing?.matchMode) === 'all' ? 'all' : 'any',
    notifyOnInitial: input.notifyOnInitial !== undefined
      ? Boolean(input.notifyOnInitial)
      : Boolean(existing?.notifyOnInitial),
    channelIds: toArray(input.channelIds ?? existing?.channelIds),
  }
}

export async function registerBrowserTask(store, input) {
  const state = store.snapshot()
  const existing = state.browserTasks.find((task) => (
    task.installationId === input.installationId && task.clientTaskId === input.clientTaskId
  ))
  const normalized = normalizeBrowserTaskInput(input, { existing })
  const now = new Date().toISOString()
  const task = {
    ...normalized,
    id: existing?.id || crypto.randomUUID(),
    revision: (existing?.revision || 0) + 1,
    status: 'online',
    lastSeenAt: now,
    lastCheckedAt: existing?.lastCheckedAt || '',
    lastChangedAt: existing?.lastChangedAt || '',
    lastError: '',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }

  await store.update((draft) => {
    const index = draft.browserTasks.findIndex((item) => item.id === task.id)
    if (index >= 0) draft.browserTasks[index] = task
    else draft.browserTasks.push(task)
  })
  await store.addEvent({
    type: existing ? 'browser_task_updated' : 'browser_task_created',
    taskId: task.id,
    taskName: task.title,
    message: existing ? '浏览器任务配置已同步' : '浏览器页面已绑定到哨塔',
  })
  return task
}

export async function updateBrowserTask(store, id, input) {
  const state = store.snapshot()
  const existing = state.browserTasks.find((task) => task.id === id)
  if (!existing) throw new Error('浏览器任务不存在')

  const normalized = normalizeBrowserTaskInput({ ...existing, ...input }, { existing })
  const task = {
    ...existing,
    ...normalized,
    id: existing.id,
    revision: (existing.revision || 0) + 1,
    updatedAt: new Date().toISOString(),
  }
  await store.update((draft) => {
    draft.browserTasks = draft.browserTasks.map((item) => item.id === id ? task : item)
  })
  await store.addEvent({
    type: 'browser_task_updated',
    taskId: task.id,
    taskName: task.title,
    message: `后台已更新刷新间隔为 ${task.intervalSec} 秒`,
  })
  return task
}

export async function deleteBrowserTask(store, id) {
  const state = store.snapshot()
  const existing = state.browserTasks.find((task) => task.id === id)
  if (!existing) throw new Error('浏览器任务不存在')
  await store.update((draft) => {
    draft.browserTasks = draft.browserTasks.filter((task) => task.id !== id)
    draft.browserSnapshots = draft.browserSnapshots.filter((snapshot) => snapshot.browserTaskId !== id)
  })
  await store.addEvent({
    type: 'browser_task_deleted',
    taskName: existing.title,
    message: '浏览器任务已从后台移除',
  })
  return existing
}

export function getBrowserTaskSync(state, installationId) {
  const tasks = state.browserTasks
    .filter((task) => task.installationId === installationId)
    .map((task) => ({
      id: task.id,
      clientTaskId: task.clientTaskId,
      tabId: task.tabId,
      url: task.url,
      title: task.title,
      enabled: task.enabled,
      intervalSec: task.intervalSec,
      selector: task.selector,
      selectorType: task.selectorType,
      includeKeywords: task.includeKeywords,
      excludeKeywords: task.excludeKeywords,
      matchMode: task.matchMode,
      notifyOnInitial: task.notifyOnInitial,
      channelIds: task.channelIds,
      revision: task.revision,
      updatedAt: task.updatedAt,
    }))
  return { tasks, serverTime: new Date().toISOString() }
}

export function createSnapshotHash(content) {
  return createHash('sha256').update(String(content || '')).digest('hex')
}
