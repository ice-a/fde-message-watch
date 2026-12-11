const CHANNEL_TYPES = new Set(['feishu', 'bark', 'webhook'])

export function normalizeChannel(channel) {
  const type = String(channel.type || '').toLowerCase()
  if (!CHANNEL_TYPES.has(type)) throw new Error('不支持的通知渠道类型')
  const url = String(channel.url || '').trim()
  if (!url) throw new Error('通知地址不能为空')
  if (!/^https?:\/\//i.test(url)) throw new Error('通知地址必须是 http 或 https URL')

  return {
    ...channel,
    id: channel.id || crypto.randomUUID(),
    name: String(channel.name || type).trim(),
    type,
    url,
    enabled: channel.enabled !== false,
    headers: channel.headers && typeof channel.headers === 'object' ? channel.headers : {},
    createdAt: channel.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function withDefaultHeaders(headers = {}) {
  return {
    'content-type': 'application/json',
    ...headers,
  }
}

export async function sendNotification(channel, payload, fetchImpl = fetch) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  const headers = withDefaultHeaders(channel.headers)

  let body
  if (channel.type === 'feishu') {
    body = JSON.stringify({
      msg_type: 'text',
      content: { text: payload.text },
    })
  } else if (channel.type === 'bark') {
    body = JSON.stringify({
      title: payload.title,
      body: payload.text,
      group: payload.group,
      url: payload.url,
    })
  } else {
    body = JSON.stringify(payload)
  }

  try {
    const response = await fetchImpl(channel.url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    })
    const responseText = await response.text()
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}${responseText ? `: ${responseText.slice(0, 240)}` : ''}`)
    }
    return { ok: true, status: response.status, response: responseText.slice(0, 500) }
  } finally {
    clearTimeout(timeout)
  }
}

export function buildPayload({ event, title, text, task, content }) {
  return {
    event,
    title,
    text,
    task: task ? {
      id: task.id,
      name: task.name,
      url: task.url,
    } : undefined,
    content,
    timestamp: new Date().toISOString(),
  }
}
