<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'

const state = reactive({
  tasks: [],
  channels: [],
  browserTasks: [],
  events: [],
  settings: {},
})
const token = ref(localStorage.getItem('watch-admin-token') || '')
const activeView = ref('overview')
const loading = ref(true)
const error = ref('')
const notice = ref('')
const mobileNav = ref(false)
const taskDialog = ref(false)
const channelDialog = ref(false)
const settingsDialog = ref(false)
const editingTask = ref(null)
const editingChannel = ref(null)
const saving = ref(false)
const now = ref(new Date())

const taskForm = reactive({
  name: '', url: '', enabled: true, intervalSec: 300, timeoutMs: 15000,
  selector: '', selectorType: 'css', matchMode: 'any', includeKeywords: '', excludeKeywords: '',
  channelIds: [], notifyOnError: true, notifyOnInitial: false, requestHeadersText: '',
})
const channelForm = reactive({ name: '', type: 'feishu', url: '', enabled: true, headersText: '' })
const settingsForm = reactive({
  defaultIntervalSec: 300, defaultTimeoutMs: 15000, maxResponseBytes: 3000000, concurrency: 5,
})

const stats = computed(() => ({
  total: state.tasks.length,
  healthy: state.tasks.filter((task) => task.status === 'healthy').length,
  error: state.tasks.filter((task) => task.status === 'error').length,
  events: state.events.filter((event) => event.type === 'changed').length,
}))

const recentEvents = computed(() => state.events.slice(0, 12))
const taskTitle = computed(() => editingTask.value ? '编辑监控任务' : '新建监控任务')
const channelTitle = computed(() => editingChannel.value ? '编辑通知渠道' : '添加通知渠道')

function api(path, options = {}) {
  const headers = { 'content-type': 'application/json', ...(options.headers || {}) }
  if (token.value) headers['x-admin-token'] = token.value
  return fetch(`/api${path}`, { ...options, headers }).then(async (response) => {
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `请求失败（${response.status}）`)
    }
    if (response.status === 204) return null
    return response.json()
  })
}

async function loadState(silent = false) {
  if (!silent) loading.value = true
  try {
    const data = await api('/state')
    Object.assign(state, data)
    Object.assign(settingsForm, state.settings)
    error.value = ''
  } catch (requestError) {
    error.value = requestError.message
  } finally {
    loading.value = false
  }
}

function showNotice(message) {
  notice.value = message
  window.clearTimeout(showNotice.timer)
  showNotice.timer = window.setTimeout(() => { notice.value = '' }, 2600)
}

function saveToken() {
  localStorage.setItem('watch-admin-token', token.value.trim())
  loadState()
}

function resetTaskForm() {
  Object.assign(taskForm, {
    name: '', url: '', enabled: true, intervalSec: Number(state.settings.defaultIntervalSec || 300),
    timeoutMs: Number(state.settings.defaultTimeoutMs || 15000), selector: '', selectorType: 'css', matchMode: 'any',
    includeKeywords: '', excludeKeywords: '', channelIds: [], notifyOnError: true,
    notifyOnInitial: false, requestHeadersText: '',
  })
}

function openTask(task = null) {
  editingTask.value = task
  resetTaskForm()
  if (task) {
    Object.assign(taskForm, {
      ...task,
      includeKeywords: task.includeKeywords.join(', '),
      excludeKeywords: task.excludeKeywords.join(', '),
      channelIds: [...task.channelIds],
      requestHeadersText: task.requestHeaders ? JSON.stringify(task.requestHeaders, null, 2) : '',
    })
  }
  taskDialog.value = true
}

function openChannel(channel = null) {
  editingChannel.value = channel
  Object.assign(channelForm, channel ? {
    ...channel,
    headersText: channel.headers ? JSON.stringify(channel.headers, null, 2) : '',
  } : {
    name: '', type: 'feishu', url: '', enabled: true, headersText: '',
  })
  channelDialog.value = true
}

async function saveTask() {
  saving.value = true
  try {
    const body = { ...taskForm, requestHeaders: parseHeaders(taskForm.requestHeadersText) }
    if (editingTask.value) await api(`/tasks/${editingTask.value.id}`, { method: 'PUT', body: JSON.stringify(body) })
    else await api('/tasks', { method: 'POST', body: JSON.stringify(body) })
    taskDialog.value = false
    await loadState(true)
    showNotice(editingTask.value ? '任务已更新' : '任务已创建并开始首次检测')
  } catch (requestError) {
    error.value = requestError.message
  } finally {
    saving.value = false
  }
}

async function saveChannel() {
  saving.value = true
  try {
    const body = { ...channelForm, headers: parseHeaders(channelForm.headersText) }
    if (editingChannel.value) await api(`/channels/${editingChannel.value.id}`, { method: 'PUT', body: JSON.stringify(body) })
    else await api('/channels', { method: 'POST', body: JSON.stringify(body) })
    channelDialog.value = false
    await loadState(true)
    showNotice('通知渠道已保存')
  } catch (requestError) {
    error.value = requestError.message
  } finally {
    saving.value = false
  }
}

async function saveSettings() {
  saving.value = true
  try {
    await api('/settings', { method: 'PUT', body: JSON.stringify(settingsForm) })
    settingsDialog.value = false
    await loadState(true)
    showNotice('全局设置已保存')
  } catch (requestError) {
    error.value = requestError.message
  } finally {
    saving.value = false
  }
}

function parseHeaders(value) {
  if (!value || !String(value).trim()) return {}
  try {
    const parsed = JSON.parse(value)
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('请求头必须是 JSON 对象')
    return Object.fromEntries(Object.entries(parsed).filter(([, item]) => String(item).trim()))
  } catch (error) {
    throw new Error(`请求头 JSON 无效：${error.message}`)
  }
}

async function runTask(task) {
  try {
    await api(`/tasks/${task.id}/run`, { method: 'POST' })
    showNotice(`已开始检测「${task.name}」`)
    window.setTimeout(() => loadState(true), 1200)
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function toggleTask(task) {
  try {
    await api(`/tasks/${task.id}`, { method: 'PUT', body: JSON.stringify({ enabled: !task.enabled }) })
    await loadState(true)
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function removeTask(task) {
  if (!window.confirm(`删除任务「${task.name}」？此操作不可撤销。`)) return
  try {
    await api(`/tasks/${task.id}`, { method: 'DELETE' })
    await loadState(true)
    showNotice('任务已删除')
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function updateBrowserTask(task, changes) {
  try {
    await api(`/browser/tasks/${task.id}`, { method: 'PUT', body: JSON.stringify(changes) })
    await loadState(true)
    showNotice('浏览器任务配置已同步到插件')
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function removeBrowserTask(task) {
  if (!window.confirm(`移除浏览器任务「${task.title}」？插件下次同步后会停止检测。`)) return
  try {
    await api(`/browser/tasks/${task.id}`, { method: 'DELETE' })
    await loadState(true)
    showNotice('浏览器任务已移除')
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function testChannel(channel) {
  try {
    await api(`/channels/${channel.id}/test`, { method: 'POST' })
    showNotice('测试消息已发送')
    await loadState(true)
  } catch (requestError) {
    error.value = requestError.message
  }
}

async function removeChannel(channel) {
  if (!window.confirm(`删除渠道「${channel.name}」？`)) return
  try {
    await api(`/channels/${channel.id}`, { method: 'DELETE' })
    await loadState(true)
  } catch (requestError) {
    error.value = requestError.message
  }
}

function formatTime(value) {
  if (!value) return '尚未检测'
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(value))
}

function relativeTime(value) {
  if (!value) return '—'
  const seconds = Math.floor((now.value - new Date(value).getTime()) / 1000)
  if (seconds < 60) return `${Math.max(0, seconds)} 秒前`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`
  return `${Math.floor(seconds / 86400)} 天前`
}

function channelTypeLabel(type) {
  return { feishu: '飞书机器人', bark: 'Bark', webhook: '通用 Webhook' }[type] || type
}

function eventLabel(type) {
  return { changed: '内容变更', created: '建立基线', error: '检测失败', channel_test: '渠道测试', scheduler_error: '调度异常' }[type] || type
}

let pollTimer
let clockTimer
onMounted(async () => {
  await loadState()
  pollTimer = window.setInterval(() => loadState(true), 10_000)
  clockTimer = window.setInterval(() => { now.value = new Date() }, 1000)
})
onUnmounted(() => {
  window.clearInterval(pollTimer)
  window.clearInterval(clockTimer)
})
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <button class="mobile-toggle" @click="mobileNav = !mobileNav" aria-label="切换导航">☰</button>
      <div class="brand">
        <div class="brand-mark"><span></span><span></span><span></span></div>
        <div><strong>哨塔</strong><small>WEB WATCHTOWER</small></div>
      </div>
      <div class="clock"><span class="live-dot"></span><span>值班监控中</span><b>{{ now.toLocaleTimeString('zh-CN', { hour12: false }) }}</b></div>
    </header>

    <aside class="sidebar" :class="{ open: mobileNav }">
      <nav>
        <button :class="{ active: activeView === 'overview' }" @click="activeView = 'overview'; mobileNav = false"><span>⌁</span> 总览</button>
        <button :class="{ active: activeView === 'tasks' }" @click="activeView = 'tasks'; mobileNav = false"><span>◎</span> 监控任务 <em>{{ stats.total }}</em></button>
        <button :class="{ active: activeView === 'browser' }" @click="activeView = 'browser'; mobileNav = false"><span>⌘</span> 浏览器任务 <em>{{ state.browserTasks.length }}</em></button>
        <button :class="{ active: activeView === 'channels' }" @click="activeView = 'channels'; mobileNav = false"><span>↗</span> 通知渠道 <em>{{ state.channels.length }}</em></button>
        <button :class="{ active: activeView === 'events' }" @click="activeView = 'events'; mobileNav = false"><span>≋</span> 事件记录</button>
      </nav>
      <div class="sidebar-foot">
        <span>部署状态</span>
        <strong><i></i> 服务在线</strong>
        <small>数据持久化 · JSON Store</small>
      </div>
    </aside>

    <main class="main">
      <section class="page-head">
        <div>
          <p class="eyebrow">MONITORING CONSOLE</p>
          <h1>{{ activeView === 'overview' ? '值班总览' : activeView === 'tasks' ? '监控任务' : activeView === 'browser' ? '浏览器任务' : activeView === 'channels' ? '通知渠道' : '事件记录' }}</h1>
          <p class="sub">{{ activeView === 'overview' ? '所有网页哨兵的状态与最新动静。' : activeView === 'tasks' ? '管理页面、检查频率、过滤规则和推送目标。' : activeView === 'browser' ? '管理插件绑定的登录页面，并控制插件刷新频率。' : activeView === 'channels' ? '管理飞书、Bark 和通用 Webhook 推送地址。' : '按时间倒序查看检测与推送记录。' }}</p>
        </div>
        <div class="head-actions">
          <button class="ghost" @click="settingsDialog = true">全局设置</button>
          <button class="primary" @click="openTask()">＋ 新建任务</button>
        </div>
      </section>

      <div v-if="error" class="banner error-banner"><span>!</span><p>{{ error }}</p><button @click="error = ''">×</button></div>

      <template v-if="activeView === 'overview'">
        <section class="metric-grid">
          <article class="metric"><span>监控目标</span><strong>{{ stats.total.toString().padStart(2, '0') }}</strong><small>个网页正在值守</small></article>
          <article class="metric healthy"><span>运行正常</span><strong>{{ stats.healthy.toString().padStart(2, '0') }}</strong><small>上次检测可达</small></article>
          <article class="metric danger"><span>当前异常</span><strong>{{ stats.error.toString().padStart(2, '0') }}</strong><small>需要人工介入</small></article>
          <article class="metric signal"><span>更新事件</span><strong>{{ stats.events.toString().padStart(2, '0') }}</strong><small>最近 100 条记录内</small></article>
        </section>

        <section class="overview-grid">
          <article class="panel watch-list">
            <div class="panel-head"><div><span class="kicker">ACTIVE WATCHES</span><h2>网页哨兵</h2></div><button class="text-button" @click="activeView = 'tasks'">查看全部 →</button></div>
            <div v-if="!state.tasks.length" class="empty compact">
              <div class="radar"><i></i></div><strong>还没有部署哨兵</strong><p>新建第一个监控任务，系统会立即建立内容基线。</p>
              <button class="primary" @click="openTask()">部署第一个任务</button>
            </div>
            <div v-else class="task-rows">
              <div v-for="task in state.tasks.slice(0, 6)" :key="task.id" class="task-row">
                <span class="status-lamp" :class="task.status"></span>
                <div class="task-main"><strong>{{ task.name }}</strong><small>{{ task.url }}</small></div>
                <div class="task-meta"><b>{{ task.status === 'error' ? '异常' : task.status === 'healthy' ? '正常' : '待命' }}</b><small>{{ relativeTime(task.lastCheckedAt) }}</small></div>
                <button class="icon-button" title="立即检测" @click="runTask(task)">↻</button>
              </div>
            </div>
          </article>

          <article class="panel event-stream">
            <div class="panel-head"><div><span class="kicker">LIVE SIGNALS</span><h2>最近动静</h2></div><button class="text-button" @click="activeView = 'events'">全部记录 →</button></div>
            <div v-if="!recentEvents.length" class="empty compact"><strong>信号静默</strong><p>任务产生变化或异常后会显示在这里。</p></div>
            <ol v-else class="event-list">
              <li v-for="event in recentEvents.slice(0, 7)" :key="event.id">
                <span class="event-dot" :class="event.type"></span>
                <div><strong>{{ event.taskName || event.channelName || eventLabel(event.type) }}</strong><p>{{ event.message }}</p></div>
                <time>{{ relativeTime(event.createdAt) }}</time>
              </li>
            </ol>
          </article>
        </section>
      </template>

      <template v-else-if="activeView === 'tasks'">
        <section class="panel">
          <div class="panel-head"><div><span class="kicker">TASK REGISTRY</span><h2>全部监控任务</h2></div><span class="counter">{{ state.tasks.length }} TASKS</span></div>
          <div v-if="!state.tasks.length" class="empty"><div class="radar"><i></i></div><strong>监控列表为空</strong><p>添加一个网页地址，哨塔会按设定频率检查并推送变化。</p><button class="primary" @click="openTask()">新建任务</button></div>
          <div v-else class="data-list">
            <article v-for="task in state.tasks" :key="task.id" class="data-card">
              <div class="data-title"><span class="status-lamp" :class="task.status"></span><div><h3>{{ task.name }}</h3><a :href="task.url" target="_blank" rel="noreferrer">{{ task.url }}</a></div><label class="switch"><input type="checkbox" :checked="task.enabled" @change="toggleTask(task)"><span></span></label></div>
              <div class="data-facts"><span><small>检查频率</small><b>{{ task.intervalSec }} 秒</b></span><span><small>匹配规则</small><b>{{ task.includeKeywords.length ? (task.matchMode === 'all' ? '全部关键词' : '任一关键词') : '内容变化' }}</b></span><span><small>上次检查</small><b>{{ relativeTime(task.lastCheckedAt) }}</b></span><span><small>推送渠道</small><b>{{ task.channelIds.length ? task.channelIds.length : state.channels.length }} 个</b></span></div>
              <p v-if="task.lastError" class="inline-error">{{ task.lastError }}</p>
              <div class="card-actions"><button @click="runTask(task)">立即检测</button><button @click="openTask(task)">编辑</button><button class="danger-text" @click="removeTask(task)">删除</button></div>
            </article>
          </div>
        </section>
      </template>

      <template v-else-if="activeView === 'browser'">
        <section class="panel">
          <div class="panel-head"><div><span class="kicker">BROWSER BINDINGS</span><h2>插件绑定页面</h2></div><span class="counter">{{ state.browserTasks.length }} TASKS</span></div>
          <div v-if="!state.browserTasks.length" class="empty"><div class="radar"><i></i></div><strong>还没有浏览器页面</strong><p>先打开需要登录的网页，在 Chrome 或 Firefox 插件中配置并点击“绑定此页面到后台”。</p></div>
          <div v-else class="data-list browser-task-list">
            <article v-for="task in state.browserTasks" :key="task.id" class="data-card">
              <div class="data-title"><span class="status-lamp" :class="task.status === 'online' ? 'healthy' : 'error'"></span><div><h3>{{ task.title }}</h3><a :href="task.url" target="_blank" rel="noreferrer">{{ task.url }}</a></div><label class="switch"><input type="checkbox" :checked="task.enabled" @change="updateBrowserTask(task, { enabled: $event.target.checked })"><span></span></label></div>
              <div class="data-facts"><span><small>刷新频率</small><b>{{ task.intervalSec }} 秒</b></span><span><small>提取方式</small><b>{{ task.selectorType === 'xpath' ? 'XPath' : 'CSS' }}</b></span><span><small>上次检测</small><b>{{ relativeTime(task.lastCheckedAt) }}</b></span><span><small>插件状态</small><b>{{ task.status === 'online' ? '在线' : '离线' }}</b></span></div>
              <label class="inline-field">后台刷新间隔（秒）<input :value="task.intervalSec" type="number" min="30" max="86400" @change="updateBrowserTask(task, { intervalSec: Number($event.target.value) })"></label>
              <div class="card-actions"><button @click="updateBrowserTask(task, { intervalSec: Math.max(30, task.intervalSec - 30) })">加快 30 秒</button><button @click="updateBrowserTask(task, { intervalSec: Math.min(86400, task.intervalSec + 30) })">放慢 30 秒</button><button class="danger-text" @click="removeBrowserTask(task)">移除任务</button></div>
            </article>
          </div>
        </section>
      </template>

      <template v-else-if="activeView === 'channels'">
        <section class="panel">
          <div class="panel-head"><div><span class="kicker">DELIVERY ROUTES</span><h2>消息投递渠道</h2></div><button class="primary" @click="openChannel()">＋ 添加渠道</button></div>
          <div v-if="!state.channels.length" class="empty"><strong>尚未配置通知渠道</strong><p>添加飞书机器人、Bark 或通用 Webhook，变化才能及时送达。</p><button class="primary" @click="openChannel()">添加第一个渠道</button></div>
          <div v-else class="channel-grid">
            <article v-for="channel in state.channels" :key="channel.id" class="channel-card">
              <div class="channel-icon" :class="channel.type">{{ channel.type === 'feishu' ? '飞' : channel.type === 'bark' ? 'B' : 'W' }}</div>
              <div class="channel-copy"><span>{{ channelTypeLabel(channel.type) }}</span><h3>{{ channel.name }}</h3><p>{{ channel.url.replace(/\/+$/, '').slice(0, 38) }}{{ channel.url.length > 38 ? '…' : '' }}</p></div>
              <span class="pill" :class="{ off: !channel.enabled }">{{ channel.enabled ? '已启用' : '已停用' }}</span>
              <div class="card-actions"><button @click="testChannel(channel)">发送测试</button><button @click="openChannel(channel)">编辑</button><button class="danger-text" @click="removeChannel(channel)">删除</button></div>
            </article>
          </div>
        </section>
      </template>

      <template v-else>
        <section class="panel">
          <div class="panel-head"><div><span class="kicker">EVENT ARCHIVE</span><h2>事件时间线</h2></div><span class="counter">{{ state.events.length }} EVENTS</span></div>
          <div v-if="!state.events.length" class="empty"><strong>暂无事件</strong><p>检测变化、失败和测试消息都会记录在这里。</p></div>
          <div v-else class="timeline">
            <article v-for="event in state.events" :key="event.id">
              <time>{{ formatTime(event.createdAt) }}</time><span class="event-dot" :class="event.type"></span>
              <div><strong>{{ eventLabel(event.type) }}</strong><h3>{{ event.taskName || event.channelName || '系统事件' }}</h3><p>{{ event.message }}</p><small v-if="event.deliveries?.length">投递：{{ event.deliveries.map(item => `${item.channelName}${item.ok ? ' ✓' : ' ✕'}`).join(' · ') }}</small></div>
            </article>
          </div>
        </section>
      </template>

      <footer class="footer"><span>哨塔 WEB WATCHTOWER</span><span>自托管网页变更监控 · 2026</span></footer>
    </main>

    <div v-if="taskDialog" class="modal-backdrop" @click.self="taskDialog = false">
      <section class="modal">
        <header><div><span class="kicker">DEPLOY WATCH</span><h2>{{ taskTitle }}</h2></div><button class="close" @click="taskDialog = false">×</button></header>
        <form @submit.prevent="saveTask">
          <div class="form-grid two">
            <label>任务名称<input v-model="taskForm.name" required placeholder="例如：系统公告"></label>
            <label>检测间隔（秒）<input v-model.number="taskForm.intervalSec" type="number" min="30" max="86400" required></label>
          </div>
          <label>监控网址<input v-model="taskForm.url" type="url" required placeholder="https://example.com/notice"></label>
          <label>选择器类型<select v-model="taskForm.selectorType"><option value="css">CSS Selector</option><option value="xpath">XPath</option></select></label>
          <label>内容选择器 <small>{{ taskForm.selectorType === 'xpath' ? '例如：//div[@class=\'news\']' : '例如：#latest-news .item' }}</small><input v-model="taskForm.selector" :placeholder="taskForm.selectorType === 'xpath' ? '//div[@class=\'news\']' : '#latest-news .item'"></label>
          <div class="form-grid two">
            <label>包含关键词<input v-model="taskForm.includeKeywords" placeholder="发布, 上线, 公告"></label>
            <label>排除关键词<input v-model="taskForm.excludeKeywords" placeholder="广告, 加载中"></label>
          </div>
          <label>匹配方式<select v-model="taskForm.matchMode"><option value="any">任一关键词命中</option><option value="all">全部关键词命中</option></select></label>
          <fieldset><legend>推送渠道</legend><label v-for="channel in state.channels" :key="channel.id" class="check-line"><input v-model="taskForm.channelIds" type="checkbox" :value="channel.id"><span>{{ channel.name }} <small>{{ channelTypeLabel(channel.type) }}</small></span></label><p v-if="!state.channels.length" class="hint">未选择时使用全部已启用渠道；也可以先添加渠道。</p></fieldset>
          <div class="form-grid two"><label class="check-line"><input v-model="taskForm.notifyOnError" type="checkbox"><span>失败时通知</span></label><label class="check-line"><input v-model="taskForm.notifyOnInitial" type="checkbox"><span>首次检测也通知</span></label></div>
          <label>请求头 <small>JSON 对象，可选</small><textarea v-model="taskForm.requestHeadersText" rows="3" spellcheck="false" placeholder='{"Authorization": "Bearer ..."}'></textarea></label>
          <footer><button type="button" class="ghost" @click="taskDialog = false">取消</button><button class="primary" :disabled="saving">{{ saving ? '保存中…' : '保存并启动' }}</button></footer>
        </form>
      </section>
    </div>

    <div v-if="channelDialog" class="modal-backdrop" @click.self="channelDialog = false">
      <section class="modal narrow">
        <header><div><span class="kicker">DELIVERY ROUTE</span><h2>{{ channelTitle }}</h2></div><button class="close" @click="channelDialog = false">×</button></header>
        <form @submit.prevent="saveChannel">
          <label>渠道名称<input v-model="channelForm.name" required placeholder="例如：研发群机器人"></label>
          <label>渠道类型<select v-model="channelForm.type"><option value="feishu">飞书机器人</option><option value="bark">Bark</option><option value="webhook">通用 Webhook</option></select></label>
          <label>Webhook 地址<input v-model="channelForm.url" type="url" required placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."></label>
          <label>请求头 <small>JSON 对象，可选</small><textarea v-model="channelForm.headersText" rows="3" spellcheck="false" placeholder='{"X-Token": "..."}'></textarea></label>
          <p class="hint">飞书发送文本消息；Bark 发送标题与正文；通用 Webhook 发送结构化 JSON。</p>
          <footer><button type="button" class="ghost" @click="channelDialog = false">取消</button><button class="primary" :disabled="saving">{{ saving ? '保存中…' : '保存渠道' }}</button></footer>
        </form>
      </section>
    </div>

    <div v-if="settingsDialog" class="modal-backdrop" @click.self="settingsDialog = false">
      <section class="modal narrow">
        <header><div><span class="kicker">SYSTEM CONFIG</span><h2>全局设置</h2></div><button class="close" @click="settingsDialog = false">×</button></header>
        <form @submit.prevent="saveSettings">
          <div class="form-grid two"><label>默认间隔（秒）<input v-model.number="settingsForm.defaultIntervalSec" type="number" min="30"></label><label>默认超时（毫秒）<input v-model.number="settingsForm.defaultTimeoutMs" type="number" min="1000"></label></div>
          <div class="form-grid two"><label>最大响应（字节）<input v-model.number="settingsForm.maxResponseBytes" type="number" min="10000"></label><label>并发检测数<input v-model.number="settingsForm.concurrency" type="number" min="1" max="20"></label></div>
          <label>管理访问令牌<input v-model="token" type="password" placeholder="与 ADMIN_TOKEN 一致"><small>令牌只保存在当前浏览器</small></label>
          <button type="button" class="ghost full" @click="saveToken">保存访问令牌并重试</button>
          <footer><button type="button" class="ghost" @click="settingsDialog = false">取消</button><button class="primary" :disabled="saving">{{ saving ? '保存中…' : '保存设置' }}</button></footer>
        </form>
      </section>
    </div>

    <div v-if="notice" class="toast">{{ notice }}</div>
    <div v-if="loading" class="loading-screen"><div class="radar large"><i></i></div><span>正在连接监控站…</span></div>
  </div>
</template>
