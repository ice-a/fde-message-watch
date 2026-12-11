import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { JsonStore } from '../src/server/store.js'
import { normalizeSnapshot, processSnapshot } from '../src/server/browser-snapshot.js'

async function createStore(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fde-browser-'))
  const store = new JsonStore(path.join(directory, 'state.json'))
  await store.init()
  t.after(() => rm(directory, { recursive: true, force: true }))
  return store
}

const baseSnapshot = {
  installationId: 'install-1',
  tabId: 'tab-1',
  url: 'https://example.com/news',
  title: '新闻页',
  content: '最新公告已经发布',
}

test('规范化浏览器快照并生成内容哈希', () => {
  const snapshot = normalizeSnapshot(baseSnapshot)
  assert.equal(snapshot.hash.length, 64)
  assert.equal(snapshot.content, '最新公告已经发布')
  assert.equal(snapshot.matchMode, 'any')
})

test('拒绝无效浏览器快照', () => {
  assert.throws(() => normalizeSnapshot({ ...baseSnapshot, installationId: '' }), /安装标识/)
  assert.throws(() => normalizeSnapshot({ ...baseSnapshot, url: 'file:///tmp/a' }), /HTTP 或 HTTPS/)
})

test('首次快照建立基线，变化时触发通知', async (t) => {
  const store = await createStore(t)
  const calls = []
  const fetchImpl = async (_url, options) => {
    calls.push(JSON.parse(options.body))
    return new Response('{"code":0}', { status: 200, headers: { 'content-type': 'application/json' } })
  }
  await store.update((state) => {
    state.channels.push({
      id: 'channel-1', name: '飞书', type: 'feishu', url: 'https://example.com/hook', enabled: true, headers: {},
    })
  })

  const first = await processSnapshot(store, baseSnapshot, { fetchImpl })
  assert.equal(first.firstRun, true)
  assert.equal(first.changed, false)
  assert.equal(first.shouldNotify, false)
  assert.equal(calls.length, 0)

  const second = await processSnapshot(store, { ...baseSnapshot, content: '最新公告已经发布，内容更新' }, { fetchImpl })
  assert.equal(second.changed, true)
  assert.equal(second.shouldNotify, true)
  assert.equal(calls.length, 1)
  assert.match(calls[0].content.text, /浏览器页面「新闻页」检测到内容变化/)
})

test('排除关键词阻止浏览器变更通知', async (t) => {
  const store = await createStore(t)
  const fetchImpl = async () => {
    throw new Error('不应发送通知')
  }
  await processSnapshot(store, baseSnapshot, { fetchImpl })
  const result = await processSnapshot(store, {
    ...baseSnapshot,
    content: '广告：最新公告已经发布，内容更新',
    excludeKeywords: ['广告'],
  }, { fetchImpl })
  assert.equal(result.changed, true)
  assert.equal(result.shouldNotify, false)
})

test('选区更新后以新页面重置基线', async (t) => {
  const store = await createStore(t)
  const fetchImpl = async () => {
    throw new Error('不应发送通知')
  }
  await processSnapshot(store, baseSnapshot, { fetchImpl })
  const reset = await processSnapshot(store, {
    ...baseSnapshot,
    content: '新增监控区域后的页面内容',
    resetBaseline: true,
  }, { fetchImpl })
  assert.equal(reset.firstRun, true)
  assert.equal(reset.changed, false)
  assert.equal(reset.shouldNotify, false)

  const next = await processSnapshot(store, {
    ...baseSnapshot,
    content: '新增监控区域后的页面内容已变化',
  }, { fetchImpl })
  assert.equal(next.changed, true)
  assert.equal(next.shouldNotify, true)
})
