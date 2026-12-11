function normalizeContent(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

async function hashContent(content) {
  const bytes = new TextEncoder().encode(content)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function matchesKeywords(config, content) {
  const include = config.includeKeywords || []
  const exclude = config.excludeKeywords || []
  const lower = content.toLocaleLowerCase()
  if (exclude.some((word) => word && lower.includes(word.toLocaleLowerCase()))) return false
  if (!include.length) return true
  if (config.matchMode === 'all') return include.every((word) => lower.includes(word.toLocaleLowerCase()))
  return include.some((word) => lower.includes(word.toLocaleLowerCase()))
}

async function evaluateSnapshot(previousHash, content, config) {
  const normalized = normalizeContent(content)
  const hash = await hashContent(normalized)
  const firstRun = !previousHash
  const changed = Boolean(previousHash && previousHash !== hash)
  const shouldNotify = Boolean(
    config.enabled !== false
    && (changed || (firstRun && config.notifyOnInitial))
    && matchesKeywords(config, normalized)
  )
  return { ok: true, firstRun, changed, shouldNotify, hash, content: normalized }
}

function normalizeTaskPatch(input) {
  const patch = {}
  if (input.title !== undefined) {
    const title = String(input.title || '').trim()
    if (!title) throw new Error('任务名称不能为空')
    patch.title = title
  }
  if (input.intervalSeconds !== undefined) {
    const intervalSeconds = Number(input.intervalSeconds)
    if (!Number.isFinite(intervalSeconds) || intervalSeconds < 30 || intervalSeconds > 86400) {
      throw new Error('刷新间隔必须在 30 秒到 24 小时之间')
    }
    patch.intervalSeconds = intervalSeconds
  }
  if (input.enabled !== undefined) patch.enabled = input.enabled !== false
  if (input.notifyOnInitial !== undefined) patch.notifyOnInitial = input.notifyOnInitial !== false
  if (input.selector !== undefined) patch.selector = String(input.selector || '').trim()
  if (input.selectorType !== undefined) patch.selectorType = input.selectorType === 'xpath' ? 'xpath' : 'css'
  if (input.includeKeywords !== undefined) {
    patch.includeKeywords = Array.isArray(input.includeKeywords)
      ? input.includeKeywords.map(String).map((item) => item.trim()).filter(Boolean)
      : String(input.includeKeywords || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
  }
  if (input.excludeKeywords !== undefined) {
    patch.excludeKeywords = Array.isArray(input.excludeKeywords)
      ? input.excludeKeywords.map(String).map((item) => item.trim()).filter(Boolean)
      : String(input.excludeKeywords || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean)
  }
  if (input.matchMode !== undefined) patch.matchMode = input.matchMode === 'all' ? 'all' : 'any'
  return patch
}

function applyTaskPatch(binding, patch) {
  const normalized = normalizeTaskPatch(patch)
  return {
    ...binding,
    ...normalized,
    nextCheckAt: normalized.intervalSeconds !== undefined ? Date.now() : binding.nextCheckAt,
  }
}

function sameTaskUrl(left, right) {
  try {
    const leftUrl = new URL(left)
    const rightUrl = new URL(right)
    return leftUrl.origin === rightUrl.origin && leftUrl.pathname === rightUrl.pathname
  } catch {
    return false
  }
}

function normalizeRegions(input) {
  if (!Array.isArray(input)) return []
  const regions = []
  for (const item of input) {
    const selector = String(item?.selector || '').trim()
    if (!selector) continue
    const region = {
      selector,
      selectorType: item.selectorType === 'xpath' ? 'xpath' : 'css',
      label: String(item?.label || selector).trim() || selector,
      selectedAt: String(item?.selectedAt || '').trim(),
    }
    const index = regions.findIndex((existing) => (
      existing.selector === region.selector && existing.selectorType === region.selectorType
    ))
    if (index >= 0) regions[index] = region
    else regions.push(region)
  }
  return regions
}

function appendRegion(regions, selection) {
  return normalizeRegions([...normalizeRegions(regions), selection])
}

function describeRegions(regions) {
  const normalized = normalizeRegions(regions)
  if (!normalized.length) return '整页'
  return normalized.map((region) => region.label).join(' | ')
}

globalThis.WebWatchCore = Object.freeze({
  normalizeContent,
  hashContent,
  matchesKeywords,
  evaluateSnapshot,
  normalizeTaskPatch,
  applyTaskPatch,
  sameTaskUrl,
  normalizeRegions,
  appendRegion,
  describeRegions,
})
