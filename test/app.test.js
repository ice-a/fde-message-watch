import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { JsonStore } from '../src/server/store.js'
import { createApp } from '../src/server/app.js'

async function setup(t, adminToken = '') {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fde-watch-'))
  const store = new JsonStore(path.join(directory, 'state.json'))
  await store.init()
  const scheduler = { runTask: async () => {} }
  const app = createApp({ store, scheduler, adminToken })
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  return { base, store }
}

test('健康检查无需认证', async (t) => {
  const { base } = await setup(t, 'secret')
  const response = await fetch(`${base}/api/health`)
  assert.equal(response.status, 200)
})

test('设置访问令牌后保护管理接口', async (t) => {
  const { base } = await setup(t, 'secret')
  const unauthorized = await fetch(`${base}/api/state`)
  assert.equal(unauthorized.status, 401)
  const authorized = await fetch(`${base}/api/state`, { headers: { 'x-admin-token': 'secret' } })
  assert.equal(authorized.status, 200)
})

test('创建、更新和删除监控任务', async (t) => {
  const { base } = await setup(t)
  const created = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '公告页', url: 'https://example.com/news' }),
  })
  assert.equal(created.status, 201)
  const { task } = await created.json()
  assert.equal(task.name, '公告页')
  assert.ok(task.nextRunAt)

  const updated = await fetch(`${base}/api/tasks/${task.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ intervalSec: 60 }),
  })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).task.intervalSec, 60)

  const removed = await fetch(`${base}/api/tasks/${task.id}`, { method: 'DELETE' })
  assert.equal(removed.status, 204)
})

test('拒绝无效任务参数', async (t) => {
  const { base } = await setup(t)
  const response = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '错误任务', url: 'ftp://example.com/file' }),
  })
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /HTTP 或 HTTPS/)
})

test('注册浏览器任务并通过同步接口读取', async (t) => {
  const { base } = await setup(t)
  const created = await fetch(`${base}/api/browser/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      installationId: 'install-1', clientTaskId: 'tab-1', tabId: '1',
      url: 'https://example.com/private', title: '登录后台', intervalSec: 60,
    }),
  })
  assert.equal(created.status, 201)
  const { task } = await created.json()
  assert.equal(task.intervalSec, 60)

  const updated = await fetch(`${base}/api/browser/tasks/${task.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ intervalSec: 120 }),
  })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).task.intervalSec, 120)

  const sync = await fetch(`${base}/api/browser/tasks/sync?installationId=install-1`)
  const body = await sync.json()
  assert.equal(body.tasks.length, 1)
  assert.equal(body.tasks[0].intervalSec, 120)
})

test('创建通知渠道并删除关联', async (t) => {
  const { base } = await setup(t)
  const created = await fetch(`${base}/api/channels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '机器人', type: 'feishu', url: 'https://example.com/hook' }),
  })
  assert.equal(created.status, 201)
  const { channel } = await created.json()

  const removed = await fetch(`${base}/api/channels/${channel.id}`, { method: 'DELETE' })
  assert.equal(removed.status, 204)
})
