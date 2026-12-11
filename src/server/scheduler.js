import { checkTask, notifyTaskChange, notifyTaskError } from './monitor.js'

export class MonitorScheduler {
  constructor(store, { fetchImpl = fetch } = {}) {
    this.store = store
    this.fetchImpl = fetch
    this.timer = null
    this.running = new Set()
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), 1000)
    this.timer.unref?.()
    this.tick()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
  }

  async tick() {
    const state = this.store.snapshot()
    const now = Date.now()
    const dueTasks = state.tasks.filter((task) => {
      if (!task.enabled || this.running.has(task.id)) return false
      const nextRunAt = task.nextRunAt ? new Date(task.nextRunAt).getTime() : 0
      return nextRunAt <= now
    }).slice(0, state.settings.concurrency || 5)

    await Promise.all(dueTasks.map((task) => this.runTask(task.id)))
  }

  async runTask(taskId) {
    if (this.running.has(taskId)) return
    this.running.add(taskId)
    try {
      const task = this.store.snapshot().tasks.find((item) => item.id === taskId)
      if (!task) return

      const state = this.store.snapshot()
      const result = await checkTask(task, {
        defaultTimeoutMs: state.settings.defaultTimeoutMs,
        maxResponseBytes: state.settings.maxResponseBytes,
        fetchImpl: this.fetchImpl,
      })

      const selectedChannels = state.channels.filter((channel) => {
        if (!channel.enabled) return false
        if (!task.channelIds?.length) return true
        return task.channelIds.includes(channel.id)
      })

      let deliveries = []
      if (result.ok) {
        if (result.shouldNotify) {
          deliveries = await notifyTaskChange(task, result, selectedChannels, this.fetchImpl)
        }
        await this.store.update((draft) => {
          const current = draft.tasks.find((item) => item.id === taskId)
          if (!current) return
          current.lastHash = result.hash
          current.lastContent = result.content.slice(0, 10_000)
          current.lastCheckedAt = new Date().toISOString()
          current.lastChangedAt = result.changed ? current.lastCheckedAt : current.lastChangedAt
          current.lastDurationMs = result.durationMs
          current.lastError = ''
          current.status = 'healthy'
          current.consecutiveFailures = 0
          current.nextRunAt = new Date(Date.now() + current.intervalSec * 1000).toISOString()
        })
        if (result.changed) {
          await this.store.addEvent({
            type: result.firstRun ? 'created' : 'changed',
            taskId,
            taskName: task.name,
            message: result.firstRun ? '已完成首次检测并建立内容基线' : '检测到网页内容变化',
            deliveries,
          })
        }
      } else {
        deliveries = task.notifyOnError ? await notifyTaskError(task, result.error, selectedChannels, this.fetchImpl) : []
        await this.store.update((draft) => {
          const current = draft.tasks.find((item) => item.id === taskId)
          if (!current) return
          current.lastCheckedAt = new Date().toISOString()
          current.lastDurationMs = result.durationMs
          current.lastError = result.error
          current.status = 'error'
          current.consecutiveFailures = (current.consecutiveFailures || 0) + 1
          current.nextRunAt = new Date(Date.now() + current.intervalSec * 1000).toISOString()
        })
        await this.store.addEvent({
          type: 'error',
          taskId,
          taskName: task.name,
          message: result.error,
          deliveries,
        })
      }
    } catch (error) {
      await this.store.addEvent({
        type: 'scheduler_error',
        taskId,
        message: error.message || String(error),
      })
    } finally {
      this.running.delete(taskId)
    }
  }
}
