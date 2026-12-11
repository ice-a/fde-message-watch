import path from 'node:path'
import { JsonStore } from './store.js'
import { MonitorScheduler } from './scheduler.js'
import { createApp } from './app.js'

const port = Number(process.env.PORT || 3000)
const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), 'data')
const store = new JsonStore(path.join(dataDir, 'state.json'))
await store.init()

const scheduler = new MonitorScheduler(store)
const app = createApp({
  store,
  scheduler,
  adminToken: process.env.ADMIN_TOKEN || '',
})

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`哨塔网页监控已启动：http://0.0.0.0:${port}`)
  if (process.env.ADMIN_TOKEN) console.log('管理接口已启用访问令牌保护')
  scheduler.start()
})

function shutdown(signal) {
  console.log(`收到 ${signal}，正在停止服务`)
  scheduler.stop()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
