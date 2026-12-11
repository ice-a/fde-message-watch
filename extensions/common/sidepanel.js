const extensionApi = globalThis.chrome ?? globalThis.browser
const runtime = extensionApi.runtime
const tabs = extensionApi.tabs
const storage = extensionApi.storage

const elements = Object.fromEntries([
  'state', 'page-title', 'scan', 'register', 'sync', 'pick', 'selected-region', 'binding-status', 'config-form', 'backend-mode', 'server-fields',
  'server-url', 'token', 'interval', 'match-mode', 'include', 'exclude', 'enabled', 'desktop-notifications', 'notify-initial',
  'notification-permission', 'notification-status', 'message', 'task-count', 'task-list', 'task-refresh', 'task-dialog', 'task-edit-form',
  'task-id', 'task-title', 'task-interval', 'task-match-mode', 'task-selector', 'task-include', 'task-exclude', 'task-enabled', 'task-cancel',
].map((id) => [id, document.getElementById(id)]))

let currentConfig = {}

function setMessage(text, error = false) {
  elements.message.textContent = text
  elements.message.className = error ? 'error' : 'ok'
}

function renderTasks(tasks) {
  elements['task-count'].textContent = `${tasks.length} 个任务`
  elements['task-list'].replaceChildren()
  if (!tasks.length) {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    const icon = document.createElement('span')
    const title = document.createElement('p')
    title.textContent = '暂无监控任务'
    const hint = document.createElement('small')
    hint.textContent = '绑定当前页面后，任务会显示在这里'
    empty.append(icon, title, hint)
    elements['task-list'].append(empty)
    return
  }
  for (const task of tasks) {
    const card = document.createElement('article')
    card.className = 'task-card'
    const info = document.createElement('div')
    const title = document.createElement('strong')
    title.textContent = task.title || task.url
    const url = document.createElement('a')
    url.href = task.url
    url.target = '_blank'
    url.rel = 'noreferrer'
    url.textContent = task.url
    const meta = document.createElement('small')
    const scope = task.selectedRegions?.length ? `${task.selectedRegions.length} 个区域` : '整页'
    meta.textContent = `${task.enabled ? '启用' : '停用'} · ${task.intervalSeconds} 秒 · ${scope}${task.lastError ? ` · ${task.lastError}` : ''}`
    info.append(title, url, meta)
    const notify = document.createElement('div')
    notify.className = 'notify-stats'
    const count = document.createElement('span')
    count.textContent = `通知 ${task.notificationCount || 0} 次`
    const time = document.createElement('time')
    time.textContent = task.lastNotifiedAt
      ? `最近 ${new Date(task.lastNotifiedAt).toLocaleString('zh-CN', { hour12: false })}`
      : '暂无通知'
    notify.append(count, time)
    info.append(notify)
    const actions = document.createElement('div')
    actions.className = 'task-actions'
    const scan = document.createElement('button')
    scan.type = 'button'
    scan.textContent = '检测'
    scan.addEventListener('click', async () => {
      scan.disabled = true
      const result = await runtime.sendMessage({ type: 'scan-task', clientTaskId: task.clientTaskId })
      scan.disabled = false
      setMessage(result.ok ? (result.result.changed ? '检测到页面变化，已以新页面为基准' : '检测完成，页面未变化') : result.error, !result.ok)
      await refreshTasks()
    })
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.textContent = '编辑'
    edit.addEventListener('click', () => openTaskEditor(task))
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'danger'
    remove.textContent = '删除'
    remove.addEventListener('click', async () => {
      if (!confirm(`删除任务“${task.title || task.url}”？`)) return
      const result = await runtime.sendMessage({ type: 'delete-task', clientTaskId: task.clientTaskId })
      if (!result.ok) return setMessage(result.error, true)
      setMessage('任务已删除')
      await refreshTasks()
    })
    actions.append(scan, edit, remove)
    card.append(info, actions)
    elements['task-list'].append(card)
  }
}

function openTaskEditor(task) {
  elements['task-id'].value = task.clientTaskId
  elements['task-title'].value = task.title || ''
  elements['task-interval'].value = task.intervalSeconds
  elements['task-match-mode'].value = task.matchMode || 'any'
  elements['task-selector'].value = task.selector || ''
  elements['task-include'].value = (task.includeKeywords || []).join(', ')
  elements['task-exclude'].value = (task.excludeKeywords || []).join(', ')
  elements['task-enabled'].checked = task.enabled !== false
  elements['task-dialog'].showModal()
}

async function refreshTasks() {
  try {
    const result = await runtime.sendMessage({ type: 'list-tasks' })
    if (!result?.ok) return setMessage(result?.error || '读取任务失败', true)
    renderTasks(result.tasks || [])
  } catch (error) {
    setMessage(error.message || '读取任务失败', true)
  }
}

function applyConfig(config) {
  currentConfig = config
  elements['backend-mode'].value = config.backendEnabled === false ? 'local' : 'server'
  elements['server-fields'].hidden = config.backendEnabled === false
  elements['server-url'].value = config.serverUrl
  elements.token.value = config.token
  elements.interval.value = config.intervalSeconds
  elements['match-mode'].value = config.matchMode
  elements['selected-region'].textContent = '尚未点选区域（默认整页）'
  elements.include.value = config.includeKeywords
  elements.exclude.value = config.excludeKeywords
  elements.enabled.checked = config.enabled
  elements['desktop-notifications'].checked = config.desktopNotifications !== false
  elements['notify-initial'].checked = config.notifyOnInitial
  elements.sync.disabled = config.backendEnabled === false
  elements.register.textContent = config.backendEnabled === false ? '绑定页面' : '绑定后台'
}

async function refreshPanel() {
  const [tabQuery, settings, status] = await Promise.all([
    tabs.query({ active: true, currentWindow: true }),
    runtime.sendMessage({ type: 'get-config' }),
    runtime.sendMessage({ type: 'get-status' }),
  ])
  if (!settings?.config) throw new Error('无法读取插件配置')
  if (!status) throw new Error('无法读取插件状态')
  applyConfig(settings.config)
  elements['page-title'].textContent = tabQuery[0]?.title || '无法读取当前页面'
  elements.state.textContent = status.lastError ? '异常' : '已就绪'
  elements.state.className = status.lastError ? 'error' : 'ready'
  elements['notification-status'].textContent = status.notificationPermission === 'granted'
    ? '已授权，可在侧边栏提醒'
    : '未授权，点击“授权并测试”'
  const binding = settings.bindings?.[`tab-${tabQuery[0]?.id}`]
  const selectedRegions = binding?.selectedRegions || binding?.regions || []
  const selectedText = selectedRegions.length
    ? `${selectedRegions.length} 个区域：${selectedRegions.map((region) => region.label).join(' / ')}`
    : '尚未点选区域（默认整页）'
  elements['selected-region'].textContent = selectedText
  elements['selected-region'].title = selectedText
  elements['binding-status'].textContent = binding
    ? `已绑定 · 刷新 ${binding.intervalSeconds} 秒`
    : '当前页面尚未绑定'
  elements['binding-status'].className = binding ? 'binding-status bound' : 'binding-status'
  if (status.lastError) setMessage(status.lastError, true)
  await refreshTasks()
}

elements['task-refresh'].addEventListener('click', refreshTasks)

elements['task-cancel'].addEventListener('click', () => elements['task-dialog'].close())
elements['task-cancel-secondary']?.addEventListener('click', () => elements['task-dialog'].close())

elements['task-edit-form'].addEventListener('submit', async (event) => {
  event.preventDefault()
  const result = await runtime.sendMessage({
    type: 'update-task',
    clientTaskId: elements['task-id'].value,
    patch: {
      title: elements['task-title'].value,
      intervalSeconds: Number(elements['task-interval'].value),
      matchMode: elements['task-match-mode'].value,
      selector: elements['task-selector'].value,
      includeKeywords: elements['task-include'].value,
      excludeKeywords: elements['task-exclude'].value,
      enabled: elements['task-enabled'].checked,
    },
  })
  if (!result.ok) return setMessage(result.error, true)
  elements['task-dialog'].close()
  setMessage('任务已更新')
  await refreshTasks()
})

elements['config-form'].addEventListener('submit', async (event) => {
  event.preventDefault()
  const config = {
    backendEnabled: elements['backend-mode'].value === 'server',
    serverUrl: elements['server-url'].value.trim().replace(/\/$/, ''),
    token: elements.token.value.trim(),
    intervalSeconds: Number(elements.interval.value),
    includeKeywords: elements.include.value,
    excludeKeywords: elements.exclude.value,
    matchMode: elements['match-mode'].value,
    enabled: elements.enabled.checked,
    desktopNotifications: elements['desktop-notifications'].checked,
    notifyOnInitial: elements['notify-initial'].checked,
  }
  const result = await runtime.sendMessage({ type: 'save-config', config })
  if (!result?.ok) return setMessage(result?.error || '设置保存失败', true)
  currentConfig = result.config || config
  setMessage('设置已保存')
})

elements['backend-mode'].addEventListener('change', () => {
  elements['server-fields'].hidden = elements['backend-mode'].value === 'local'
  elements.sync.disabled = elements['backend-mode'].value === 'local'
  elements.register.textContent = elements['backend-mode'].value === 'local' ? '绑定页面' : '绑定后台'
})

elements['notification-permission'].addEventListener('click', async () => {
  elements['notification-permission'].disabled = true
  const permission = await runtime.sendMessage({ type: 'request-notification-permission' })
  if (!permission.ok) {
    elements['notification-status'].textContent = '授权被拒绝，请在浏览器站点设置中允许通知'
    setMessage('未获得系统通知权限', true)
    elements['notification-permission'].disabled = false
    return
  }
  const test = await runtime.sendMessage({ type: 'test-notification' })
  elements['notification-status'].textContent = '已授权，可在侧边栏提醒'
  setMessage(test.ok ? '通知权限已授权，测试通知已发送' : test.error, !test.ok)
  elements['notification-permission'].disabled = false
})

elements.pick.addEventListener('click', async () => {
  const [tab] = await tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return setMessage('无法读取标签页', true)
  const result = await runtime.sendMessage({ type: 'start-picker', tabId: tab.id })
  if (!result.ok) return setMessage(result.error, true)
  setMessage('请在页面上点选监控区域')
})

elements.register.addEventListener('click', async () => {
  const [tab] = await tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return setMessage('无法读取标签页', true)
  elements.register.disabled = true
  elements.register.textContent = '绑定中…'
  const result = await runtime.sendMessage({ type: 'register-tab', tabId: tab.id })
  elements.register.disabled = false
  elements.register.textContent = elements['backend-mode'].value === 'local' ? '绑定页面' : '绑定后台'
  if (!result.ok) return setMessage(result.error, true)
  elements['binding-status'].textContent = `已绑定 · 刷新 ${result.binding.intervalSeconds} 秒`
  elements['binding-status'].className = 'binding-status bound'
  setMessage(elements['backend-mode'].value === 'local' ? '页面已绑定，插件独立监控' : '页面已绑定到后台')
  await refreshTasks()
})

elements.sync.addEventListener('click', async () => {
  elements.sync.disabled = true
  elements.sync.textContent = '同步中…'
  const result = await runtime.sendMessage({ type: 'sync-now' })
  elements.sync.disabled = false
  elements.sync.textContent = '同步配置'
  if (!result.ok) return setMessage(result.error, true)
  setMessage('已同步后台配置')
})

elements.scan.addEventListener('click', async () => {
  const [tab] = await tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return setMessage('无法读取标签页', true)
  elements.scan.disabled = true
  elements.scan.textContent = '检测中…'
  const result = await runtime.sendMessage({ type: 'scan-now', tabId: tab.id })
  elements.scan.disabled = false
  elements.scan.textContent = '立即检测'
  if (!result.ok) return setMessage(result.error, true)
  setMessage(result.result?.changed ? '检测到页面变化，已以新页面为基准' : '检测完成')
})

storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !(changes.config || changes.bindings)) return
  try {
    await refreshPanel()
  } catch (error) {
    setMessage(error.message || '侧边栏同步失败', true)
  }
})

tabs.onActivated.addListener(() => {
  refreshPanel().catch((error) => setMessage(error.message || '侧边栏同步失败', true))
})

tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (!changeInfo.title && !changeInfo.url && changeInfo.status !== 'complete') return
  refreshPanel().catch((error) => setMessage(error.message || '侧边栏同步失败', true))
})

refreshPanel().catch((error) => setMessage(error.message || '插件初始化失败', true))
