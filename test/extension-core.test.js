import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

async function loadCore() {
  const source = await readFile(new URL('../extensions/common/monitor-core.js', import.meta.url), 'utf8')
  const context = { crypto, globalThis: null, TextEncoder, URL }
  context.globalThis = context
  vm.runInNewContext(source, context)
  return context.WebWatchCore
}

test('独立模式首次检测建立基线', async () => {
  const core = await loadCore()
  const result = await core.evaluateSnapshot('', '回复数：15', {
    enabled: true,
    notifyOnInitial: false,
    includeKeywords: [],
    excludeKeywords: [],
    matchMode: 'any',
  })
  assert.equal(result.firstRun, true)
  assert.equal(result.changed, false)
  assert.equal(result.shouldNotify, false)
  assert.equal(result.hash.length, 64)
})

test('独立模式内容变化触发通知', async () => {
  const core = await loadCore()
  const config = {
    enabled: true,
    notifyOnInitial: false,
    includeKeywords: [],
    excludeKeywords: [],
    matchMode: 'any',
  }
  const first = await core.evaluateSnapshot('', '回复数：15', config)
  const second = await core.evaluateSnapshot(first.hash, '回复数：16', config)
  assert.equal(second.firstRun, false)
  assert.equal(second.changed, true)
  assert.equal(second.shouldNotify, true)
})

test('独立模式变化后以新页面为基准', async () => {
  const core = await loadCore()
  const config = {
    enabled: true,
    notifyOnInitial: false,
    includeKeywords: [],
    excludeKeywords: [],
    matchMode: 'any',
  }
  const first = await core.evaluateSnapshot('', '回复数：15', config)
  const second = await core.evaluateSnapshot(first.hash, '回复数：16', config)
  const third = await core.evaluateSnapshot(second.hash, '回复数：16', config)
  assert.equal(second.changed, true)
  assert.equal(second.shouldNotify, true)
  assert.equal(third.changed, false)
  assert.equal(third.shouldNotify, false)
})

test('独立模式排除关键词阻止通知', async () => {
  const core = await loadCore()
  const config = {
    enabled: true,
    notifyOnInitial: false,
    includeKeywords: [],
    excludeKeywords: ['广告'],
    matchMode: 'any',
  }
  const first = await core.evaluateSnapshot('', '正常内容', config)
  const second = await core.evaluateSnapshot(first.hash, '广告：正常内容', config)
  assert.equal(second.changed, true)
  assert.equal(second.shouldNotify, false)
})

test('任务编辑应用配置并重置检测时间', async () => {
  const core = await loadCore()
  const binding = {
    title: '旧名称',
    intervalSeconds: 60,
    enabled: true,
    selector: '',
    selectorType: 'css',
    includeKeywords: [],
    excludeKeywords: [],
    matchMode: 'any',
    nextCheckAt: 9999999999999,
  }
  const updated = core.applyTaskPatch(binding, {
    title: '新名称',
    intervalSeconds: 120,
    enabled: false,
    includeKeywords: '发布, 上线',
  })
  assert.equal(updated.title, '新名称')
  assert.equal(updated.intervalSeconds, 120)
  assert.equal(updated.enabled, false)
  assert.deepEqual(Array.from(updated.includeKeywords), ['发布', '上线'])
  assert.ok(updated.nextCheckAt < 9999999999999)
})

test('拒绝无效任务刷新间隔', async () => {
  const core = await loadCore()
  assert.throws(() => core.normalizeTaskPatch({ intervalSeconds: 10 }), /30 秒/)
})

test('同网址任务允许页面重新打开后恢复', async () => {
  const core = await loadCore()
  assert.equal(core.sameTaskUrl('https://example.com/news?id=1', 'https://example.com/news?id=2'), true)
  assert.equal(core.sameTaskUrl('https://example.com/news', 'https://example.com/other'), false)
})

test('同页多选区去重并生成监控范围', async () => {
  const core = await loadCore()
  const regions = core.appendRegion([
    { selector: '//*[@id="price"]', selectorType: 'xpath', label: '价格' },
  ], { selector: '//*[@id="stock"]', selectorType: 'xpath', label: '库存' })
  const duplicate = core.appendRegion(regions, { selector: '//*[@id="price"]', selectorType: 'xpath', label: '价格更新' })

  assert.equal(regions.length, 2)
  assert.equal(duplicate.length, 2)
  assert.equal(duplicate[0].label, '价格更新')
  assert.equal(core.describeRegions(duplicate), '价格更新 | 库存')
  assert.equal(core.describeRegions([]), '整页')
})
