import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { JsonStore } from '../src/server/store.js'
import { registerBrowserTask, updateBrowserTask, getBrowserTaskSync } from '../src/server/browser-tasks.js'
import { processSnapshot } from '../src/server/browser-snapshot.js'

async function createStore(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fde-browser-tasks-'))
  const store = new JsonStore(path.join(directory, 'state.json'))
  await store.init()
  t.after(() => rm(directory, { recursive: true, force: true }))
  return store
}

const input = {
  installationId: 'install-1',
  clientTaskId: 'tab-42',
  tabId: '42',
  url: 'https://example.com/private',
  title: '登录后台',
  intervalSec: 60,
  selector: '//div[@class="notice"]',
  selectorType: 'xpath',
  includeKeywords: ['发布'],
  excludeKeywords: [],
  matchMode: 'any',
  notifyOnInitial: false,
}

test('插件注册后后台保存浏览器任务', async (t) => {
  const store = await createStore(t)
  const task = await registerBrowserTask(store, input)
  assert.equal(task.clientTaskId, 'tab-42')
  assert.equal(task.intervalSec, 60)
  assert.equal(task.selectorType, 'xpath')
  assert.equal(task.status, 'online')
})

test('后台修改刷新间隔后同步接口返回新配置', async (t) => {
  const store = await createStore(t)
  const task = await registerBrowserTask(store, input)
  const updated = await updateBrowserTask(store, task.id, { intervalSec: 120 })
  assert.equal(updated.intervalSec, 120)
  assert.ok(updated.revision > task.revision)

  const sync = getBrowserTaskSync(store.snapshot(), 'install-1')
  assert.equal(sync.tasks.length, 1)
  assert.equal(sync.tasks[0].intervalSec, 120)
  assert.equal(sync.tasks[0].revision, updated.revision)
})

test('后台任务配置覆盖插件快照关键词与通知渠道', async (t) => {
  const store = await createStore(t)
  await registerBrowserTask(store, input)
  await store.update((state) => {
    state.channels.push({
      id: 'channel-1', name: '飞书', type: 'feishu', url: 'https://example.com/hook', enabled: true, headers: {},
    })
  })
  const calls = []
  const fetchImpl = async (_url, options) => {
    calls.push(JSON.parse(options.body))
    return new Response('{"code":0}', { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const first = await processSnapshot(store, {
    installationId: 'install-1', clientTaskId: 'tab-42', tabId: '42',
    url: input.url, title: input.title, content: '第一条内容',
  }, { fetchImpl })
  assert.equal(first.firstRun, true)
  assert.equal(calls.length, 0)

  const second = await processSnapshot(store, {
    installationId: 'install-1', clientTaskId: 'tab-42', tabId: '42',
    url: input.url, title: input.title, content: '第二条发布内容',
  }, { fetchImpl })
  assert.equal(second.changed, true)
  assert.equal(second.shouldNotify, true)
  assert.equal(calls.length, 1)
})

test('后台停用浏览器任务后快照不触发推送', async (t) => {
  const store = await createStore(t)
  const task = await registerBrowserTask(store, input)
  await updateBrowserTask(store, task.id, { enabled: false })
  const fetchImpl = async () => {
    throw new Error('不应发送通知')
  }
  await processSnapshot(store, {
    installationId: 'install-1', clientTaskId: 'tab-42', tabId: '42',
    url: input.url, title: input.title, content: '初始内容',
  }, { fetchImpl })
  const result = await processSnapshot(store, {
    installationId: 'install-1', clientTaskId: 'tab-42', tabId: '42',
    url: input.url, title: input.title, content: '变更内容',
  }, { fetchImpl })
  assert.equal(result.changed, true)
  assert.equal(result.shouldNotify, false)
})
