importScripts('monitor-core.js')

if (chrome.sidePanel) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
  chrome.sidePanel.setOptions({ path: 'sidepanel.html', enabled: true }).catch(() => {})
}

const DEFAULTS = {
  serverUrl: 'http://127.0.0.1:3000',
  token: '',
  backendEnabled: true,
  desktopNotifications: true,
  enabled: true,
  intervalSeconds: 60,
  selector: '',
  selectorType: 'css',
  includeKeywords: '',
  excludeKeywords: '',
  matchMode: 'any',
  notifyOnInitial: false,
}

async function getConfig() {
  const stored = await chrome.storage.local.get('config')
  return { ...DEFAULTS, ...(stored.config || {}) }
}

async function saveConfig(config) {
  const nextConfig = { ...(await getConfig()), ...config }
  await chrome.storage.local.set({ config: nextConfig })
  return nextConfig
}

async function getInstallationId() {
  const stored = await chrome.storage.local.get('installationId')
  if (stored.installationId) return stored.installationId
  const installationId = crypto.randomUUID()
  await chrome.storage.local.set({ installationId })
  return installationId
}

async function getBindings() {
  const stored = await chrome.storage.local.get('bindings')
  return stored.bindings || {}
}

async function saveBinding(binding) {
  const bindings = await getBindings()
  bindings[binding.clientTaskId] = binding
  await chrome.storage.local.set({ bindings })
  return binding
}

async function removeBinding(clientTaskId) {
  const bindings = await getBindings()
  delete bindings[clientTaskId]
  await chrome.storage.local.set({ bindings })
}

async function listBindings() {
  const bindings = await getBindings()
  return Object.values(bindings)
    .sort((left, right) => Number(right.createdAt || 0) - Number(left.createdAt || 0))
    .map((binding) => ({
      clientTaskId: binding.clientTaskId,
      browserTaskId: binding.browserTaskId || '',
      tabId: binding.tabId,
      url: binding.url,
      title: binding.title,
      enabled: binding.enabled !== false,
      intervalSeconds: binding.intervalSeconds,
      selector: binding.selector || '',
      selectorType: binding.selectorType || 'css',
      includeKeywords: binding.includeKeywords || [],
      excludeKeywords: binding.excludeKeywords || [],
      matchMode: binding.matchMode || 'any',
      notifyOnInitial: Boolean(binding.notifyOnInitial),
      lastCheckedAt: binding.lastCheckedAt || '',
      lastNotifiedAt: binding.lastNotifiedAt || '',
      notificationCount: Number(binding.notificationCount || 0),
      lastError: binding.lastError || '',
      createdAt: binding.createdAt || '',
    }))
}

async function updateBinding(clientTaskId, patch, config) {
  const bindings = await getBindings()
  const binding = bindings[clientTaskId]
  if (!binding) throw new Error('监控任务不存在')
  const updated = globalThis.WebWatchCore.applyTaskPatch(binding, patch)
  if (config.backendEnabled !== false && binding.browserTaskId) {
    const result = await api(`/api/browser/tasks/${binding.browserTaskId}`, config, {
      method: 'PUT',
      body: JSON.stringify({
        title: updated.title,
        enabled: updated.enabled,
        intervalSec: updated.intervalSeconds,
        selector: updated.selector,
        selectorType: updated.selectorType,
        includeKeywords: updated.includeKeywords,
        excludeKeywords: updated.excludeKeywords,
        matchMode: updated.matchMode,
        notifyOnInitial: updated.notifyOnInitial,
      }),
    })
    updated.browserTaskId = result.task.id
    updated.revision = result.task.revision
  }
  await saveBinding(updated)
  return updated
}

async function deleteBinding(clientTaskId, config) {
  const bindings = await getBindings()
  const binding = bindings[clientTaskId]
  if (!binding) throw new Error('监控任务不存在')
  if (config.backendEnabled !== false && binding.browserTaskId) {
    await api(`/api/browser/tasks/${binding.browserTaskId}`, config, { method: 'DELETE' })
  }
  await removeBinding(clientTaskId)
  return true
}

async function api(path, config, options = {}) {
  const response = await fetch(`${config.serverUrl.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(config.token ? { 'x-admin-token': config.token } : {}),
      ...(options.headers || {}),
    },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `服务返回 ${response.status}`)
  return body
}

async function collectPage(tabId, config) {
  return chrome.scripting.executeScript({
    target: { tabId },
    func: (selector, selectorType) => {
      let root
      if (selectorType === 'xpath') {
        if (!selector) return { ok: false, error: 'XPath 不能为空' }
        let result
        try {
          result = document.evaluate(selector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
        } catch (error) {
          return { ok: false, error: `XPath 表达式无效：${error.message}` }
        }
        if (!result.snapshotLength) return { ok: false, error: `XPath 未匹配到内容：${selector}` }
        root = Array.from({ length: result.snapshotLength }, (_value, index) => result.snapshotItem(index))
      } else {
        root = selector ? document.querySelector(selector) : document.body
        if (!root) return { ok: false, error: selector ? `选择器未匹配：${selector}` : '页面正文不存在' }
      }
      const nodes = Array.isArray(root) ? root : [root]
      const content = nodes.map((node) => {
        const clone = node.cloneNode(true)
        clone.querySelectorAll?.('script,style,noscript,template,svg').forEach((element) => element.remove())
        return clone.innerText || clone.textContent || ''
      }).join('\n')
      return { ok: true, title: document.title, url: location.href, content }
    },
    args: [config.selector, config.selectorType],
  }).then((results) => {
    const result = results?.[0]
    if (!result) return { ok: false, error: '无法读取页面内容' }
    const value = result.result ?? result.value
    if (value && typeof value === 'object') return value
    return { ok: false, error: '无法读取页面内容', raw: result }
  }).catch((error) => ({ ok: false, error: error.message }))
}

async function registerCurrentTab(tabId, config) {
  const installationId = await getInstallationId()
  const page = await collectPage(tabId, config)
  if (!page?.ok) throw new Error(page?.error || '无法读取页面')
  const clientTaskId = `tab-${tabId}`
  const includeKeywords = config.includeKeywords.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
  const excludeKeywords = config.excludeKeywords.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
  const binding = {
    clientTaskId,
    browserTaskId: '',
    tabId: String(tabId),
    url: page.url,
    title: page.title,
    enabled: config.enabled,
    intervalSeconds: config.intervalSeconds,
    selector: config.selector,
    selectorType: config.selectorType,
    includeKeywords,
    excludeKeywords,
    matchMode: config.matchMode,
    notifyOnInitial: config.notifyOnInitial,
    revision: 0,
    createdAt: Date.now(),
    lastHash: '',
    nextCheckAt: Date.now(),
  }

  if (config.backendEnabled !== false) {
    const result = await api('/api/browser/tasks', config, {
      method: 'POST',
      body: JSON.stringify({
        installationId,
        clientTaskId,
        tabId: String(tabId),
        url: page.url,
        title: page.title,
        enabled: config.enabled,
        intervalSec: config.intervalSeconds,
        selector: config.selector,
        selectorType: config.selectorType,
        includeKeywords,
        excludeKeywords,
        matchMode: config.matchMode,
        notifyOnInitial: config.notifyOnInitial,
      }),
    })
    binding.browserTaskId = result.task.id
    binding.intervalSeconds = result.task.intervalSec
    binding.selector = result.task.selector
    binding.selectorType = result.task.selectorType
    binding.includeKeywords = result.task.includeKeywords
    binding.excludeKeywords = result.task.excludeKeywords
    binding.matchMode = result.task.matchMode
    binding.notifyOnInitial = result.task.notifyOnInitial
    binding.revision = result.task.revision
  }

  await saveBinding(binding)
  await sendSnapshot(binding, config)
  return binding
}

async function sendDesktopNotification(binding, result) {
  if (!result.shouldNotify || !result.content) return
  const allowed = await chrome.permissions.contains({ permissions: ['notifications'] })
  if (!allowed) return
  const notificationId = `watchtower-${binding.clientTaskId}-${Date.now()}`
  await chrome.notifications.create(notificationId, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: `网页更新：${binding.title}`,
    message: result.content.slice(0, 240),
    contextMessage: binding.url,
  })
}

async function sendSnapshot(binding, config) {
  const page = await collectPage(Number(binding.tabId), {
    ...config,
    selector: binding.selector,
    selectorType: binding.selectorType,
  })
  if (!page?.ok) throw new Error(page?.error || '无法读取页面')
  let result
  if (config.backendEnabled === false) {
    result = await globalThis.WebWatchCore.evaluateSnapshot(binding.lastHash, page.content, {
      enabled: binding.enabled,
      notifyOnInitial: binding.notifyOnInitial,
      includeKeywords: binding.includeKeywords,
      excludeKeywords: binding.excludeKeywords,
      matchMode: binding.matchMode,
    })
    binding.lastHash = result.hash
    if (result.shouldNotify) {
      binding.lastNotifiedAt = new Date().toISOString()
      binding.notificationCount = Number(binding.notificationCount || 0) + 1
    }
    if (config.desktopNotifications !== false) await sendDesktopNotification(binding, result)
  } else {
    const installationId = await getInstallationId()
    result = await api('/api/browser/snapshot', config, {
      method: 'POST',
      body: JSON.stringify({
        installationId,
        clientTaskId: binding.clientTaskId,
        tabId: binding.tabId,
        url: page.url,
        title: page.title,
        content: page.content,
        selector: binding.selector,
        selectorType: binding.selectorType,
        includeKeywords: binding.includeKeywords,
        excludeKeywords: binding.excludeKeywords,
        matchMode: binding.matchMode,
        notifyOnInitial: binding.notifyOnInitial,
      }),
    })
    if (config.desktopNotifications !== false && result.shouldNotify) {
      await sendDesktopNotification(binding, { shouldNotify: true, content: page.content })
    }
  }
  binding.lastCheckedAt = new Date().toISOString()
  binding.nextCheckAt = Date.now() + binding.intervalSeconds * 1000
  await saveBinding(binding)
  return result
}

async function syncBindings(config) {
  if (config.backendEnabled === false) return { tasks: [], standalone: true }
  const installationId = await getInstallationId()
  const result = await api(`/api/browser/tasks/sync?installationId=${encodeURIComponent(installationId)}`, config)
  const bindings = await getBindings()
  const serverTaskIds = new Set(result.tasks.map((task) => task.id))
  for (const [clientTaskId, binding] of Object.entries(bindings)) {
    if (!serverTaskIds.has(binding.browserTaskId)) {
      delete bindings[clientTaskId]
      continue
    }
  }
  await chrome.storage.local.set({ bindings })
  for (const task of result.tasks) {
    const binding = bindings[task.clientTaskId]
    if (!binding) continue
    binding.enabled = task.enabled
    binding.intervalSeconds = task.intervalSec
    binding.selector = task.selector
    binding.selectorType = task.selectorType
    binding.includeKeywords = task.includeKeywords
    binding.excludeKeywords = task.excludeKeywords
    binding.matchMode = task.matchMode
    binding.notifyOnInitial = task.notifyOnInitial
    binding.revision = task.revision
    await saveBinding(binding)
  }
  return result
}

async function findTaskTab(binding) {
  if (binding.tabId) {
    try {
      const tab = await chrome.tabs.get(Number(binding.tabId))
      if (tab && globalThis.WebWatchCore.sameTaskUrl(tab.url, binding.url)) {
        binding.lastError = ''
        await saveBinding(binding)
        return tab
      }
    } catch {
      binding.tabId = ''
    }
  }
  const tabs = await chrome.tabs.query({})
  const tab = tabs.find((item) => item.url && globalThis.WebWatchCore.sameTaskUrl(item.url, binding.url))
  if (!tab) return null
  binding.tabId = String(tab.id)
  binding.tabClosed = false
  binding.lastError = ''
  await saveBinding(binding)
  return tab
}

async function scanDueBindings() {
  const config = await getConfig()
  if (!config.enabled) return
  try {
    if (config.backendEnabled !== false) await syncBindings(config)
  } catch {
    // 后台暂时不可达时继续使用插件本地配置
  }
  const bindings = await getBindings()
  const now = Date.now()
  for (const binding of Object.values(bindings)) {
    if (!binding.enabled || binding.nextCheckAt > now) continue
    try {
      const tab = await findTaskTab(binding)
      if (!tab) throw new Error('目标页面未打开，任务已保留')
      await sendSnapshot(binding, config)
    } catch (error) {
      binding.lastError = error.message
      binding.nextCheckAt = now + Math.min(binding.intervalSeconds * 1000, 60000)
      await saveBinding(binding)
    }
  }
}

async function scheduleAlarm() {
  await chrome.alarms.clear('watch-pages')
  await chrome.alarms.create('watch-pages', { periodInMinutes: 0.5 })
}

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') await chrome.storage.local.set({ config: DEFAULTS })
  await scheduleAlarm()
})

chrome.runtime.onStartup.addListener(scheduleAlarm)

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'watch-pages') await scanDueBindings()
})

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const clientTaskId = `tab-${tabId}`
  const bindings = await getBindings()
  const binding = bindings[clientTaskId]
  if (!binding) return
  binding.tabId = ''
  binding.tabClosed = true
  binding.lastError = '标签页已关闭，任务已保留'
  await saveBinding(binding)
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'element-selected') {
    getConfig().then((config) => saveConfig({
      ...config,
      selector: message.selection.selector,
      selectorType: message.selection.selectorType,
      selectedLabel: message.selection.label,
    })).then(async (config) => {
      const tabId = sender.tab?.id
      if (!tabId) throw new Error('无法识别点选页面')
      await registerCurrentTab(tabId, config)
      sendResponse({ ok: true, config })
    }).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'get-config') {
    Promise.all([getConfig(), getInstallationId(), getBindings()]).then(([config, installationId, bindings]) => sendResponse({ config, installationId, bindings }))
    return true
  }
  if (message?.type === 'list-tasks') {
    listBindings().then((tasks) => sendResponse({ ok: true, tasks })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'update-task') {
    getConfig().then((config) => updateBinding(message.clientTaskId, message.patch || {}, config))
      .then((task) => sendResponse({ ok: true, task }))
      .catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'delete-task') {
    getConfig().then((config) => deleteBinding(message.clientTaskId, config))
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'scan-task') {
    getConfig().then(async (config) => {
      const bindings = await getBindings()
      const binding = bindings[message.clientTaskId]
      if (!binding) throw new Error('监控任务不存在')
      const tab = await findTaskTab(binding)
      if (!tab) throw new Error('目标页面未打开，任务已保留')
      return sendSnapshot(binding, config)
    }).then((result) => sendResponse({ ok: true, result })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'get-status') {
    Promise.all([
      getBindings(),
      chrome.permissions.contains({ permissions: ['notifications'] }),
    ]).then(([bindings, notificationPermission]) => {
      const lastError = Object.values(bindings).map((binding) => binding.lastError).filter(Boolean).at(-1) || ''
      sendResponse({ lastError, notificationPermission: notificationPermission ? 'granted' : 'denied' })
    })
    return true
  }
  if (message?.type === 'request-notification-permission') {
    chrome.permissions.request({ permissions: ['notifications'] }, (granted) => {
      sendResponse({ ok: granted, permission: granted ? 'granted' : 'denied' })
    })
    return true
  }
  if (message?.type === 'test-notification') {
    chrome.permissions.contains({ permissions: ['notifications'] }, (allowed) => {
      if (!allowed) return sendResponse({ ok: false, error: '尚未授予系统通知权限' })
      chrome.notifications.create(`watchtower-test-${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: '哨塔网页监控',
        message: '系统桌面通知已启用，页面变化会在这里提醒。',
      }).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: error.message }))
    })
    return true
  }
  if (message?.type === 'save-config') {
    saveConfig(message.config)
      .then((config) => sendResponse({ ok: true, config }))
      .catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'start-picker') {
    chrome.scripting.executeScript({
      target: { tabId: message.tabId },
      files: ['picker.js'],
    }).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'register-tab') {
    getConfig().then((config) => registerCurrentTab(message.tabId, config)).then((binding) => sendResponse({ ok: true, binding })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'scan-now') {
    getConfig().then(async (config) => {
      const bindings = await getBindings()
      const binding = bindings[`tab-${message.tabId}`]
      if (!binding) throw new Error('当前页面尚未绑定')
      return sendSnapshot(binding, config)
    }).then((result) => sendResponse({ ok: true, result })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  if (message?.type === 'sync-now') {
    getConfig().then((config) => syncBindings(config)).then((result) => sendResponse({ ok: true, result })).catch((error) => sendResponse({ ok: false, error: error.message }))
    return true
  }
  return false
})
