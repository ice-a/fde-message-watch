import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTask, extractContent } from '../src/server/monitor.js'
import { normalizeChannel, sendNotification } from '../src/server/notifier.js'

function response(body, { status = 200, contentType = 'text/html; charset=utf-8' } = {}) {
  return new Response(body, { status, headers: { 'content-type': contentType } })
}

test('提取 HTML 正文并移除脚本与样式', () => {
  const content = extractContent('<html><body><style>x{}</style><script>alert(1)</script><h1>公告</h1><p>已经发布</p></body></html>', 'text/html')
  assert.equal(content, '公告\n已经发布')
})

test('选择器未匹配时返回明确错误', () => {
  assert.throws(() => extractContent('<div>内容</div>', 'text/html', '#missing'), /选择器未匹配/)
})

test('使用 XPath 提取多个匹配节点内容', () => {
  const html = '<div class="news"><p>第一条公告</p><p>第二条公告</p></div>'
  const content = extractContent(html, 'text/html', '//div[@class="news"]/p', 'xpath')
  assert.equal(content, '第一条公告\n第二条公告')
})

test('XPath 表达式无效或未匹配时返回明确错误', () => {
  assert.throws(() => extractContent('<div>内容</div>', 'text/html', '//p[', 'xpath'), /XPath 表达式无效/)
  assert.throws(() => extractContent('<div>内容</div>', 'text/html', '//span', 'xpath'), /XPath 未匹配/)
})

test('XPath 任务内容变化时触发通知', async () => {
  const fetchImpl = async () => response('<html><body><div class="news"><p>最新公告</p></div></body></html>')
  const task = {
    url: 'https://example.com',
    lastHash: 'old-hash',
    selector: '//div[@class="news"]',
    selectorType: 'xpath',
    includeKeywords: ['公告'],
    excludeKeywords: [],
    matchMode: 'any',
  }
  const result = await checkTask(task, { fetchImpl })
  assert.equal(result.ok, true)
  assert.equal(result.changed, true)
  assert.equal(result.shouldNotify, true)
})

test('首次检测建立基线，不默认发送通知', async () => {
  const fetchImpl = async () => response('<html><body><p>初始内容</p></body></html>')
  const task = { url: 'https://example.com', lastHash: '', includeKeywords: [] }
  const result = await checkTask(task, { fetchImpl })
  assert.equal(result.ok, true)
  assert.equal(result.firstRun, true)
  assert.equal(result.changed, false)
  assert.equal(result.shouldNotify, false)
})

test('内容变化且命中关键词时触发通知', async () => {
  const fetchImpl = async () => response('<html><body><p>新品已经发布</p></body></html>')
  const task = {
    url: 'https://example.com',
    lastHash: 'old-hash',
    includeKeywords: ['发布'],
    excludeKeywords: [],
    matchMode: 'any',
  }
  const result = await checkTask(task, { fetchImpl })
  assert.equal(result.changed, true)
  assert.equal(result.shouldNotify, true)
})

test('命中排除词时不触发通知', async () => {
  const fetchImpl = async () => response('<html><body><p>广告 商品发布</p></body></html>')
  const task = {
    url: 'https://example.com',
    lastHash: 'old-hash',
    includeKeywords: ['发布'],
    excludeKeywords: ['广告'],
    matchMode: 'any',
  }
  const result = await checkTask(task, { fetchImpl })
  assert.equal(result.changed, true)
  assert.equal(result.shouldNotify, false)
})

test('首次检测可通过配置发送通知', async () => {
  const fetchImpl = async () => response('<html><body><p>初始内容</p></body></html>')
  const task = {
    url: 'https://example.com',
    lastHash: '',
    includeKeywords: [],
    notifyOnInitial: true,
  }
  const result = await checkTask(task, { fetchImpl })
  assert.equal(result.shouldNotify, true)
})

test('飞书渠道使用文本消息协议', async () => {
  let sent
  const fetchImpl = async (_url, options) => {
    sent = JSON.parse(options.body)
    return response('{"code":0}', { contentType: 'application/json' })
  }
  const channel = normalizeChannel({ name: '飞书', type: 'feishu', url: 'https://example.com/hook' })
  await sendNotification(channel, { title: '标题', text: '正文' }, fetchImpl)
  assert.equal(sent.msg_type, 'text')
  assert.equal(sent.content.text, '正文')
})

test('Bark 渠道发送标题与正文', async () => {
  let sent
  const fetchImpl = async (_url, options) => {
    sent = JSON.parse(options.body)
    return response('{"code":200}', { contentType: 'application/json' })
  }
  const channel = normalizeChannel({ name: 'Bark', type: 'bark', url: 'https://example.com/key' })
  await sendNotification(channel, { title: '标题', text: '正文', group: '测试' }, fetchImpl)
  assert.equal(sent.title, '标题')
  assert.equal(sent.body, '正文')
})

test('拒绝无效通知渠道', () => {
  assert.throws(() => normalizeChannel({ type: 'unknown', url: 'https://example.com' }), /不支持/)
  assert.throws(() => normalizeChannel({ type: 'webhook', url: 'not-url' }), /http/)
})
