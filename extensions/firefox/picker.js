(() => {
  if (window.__fdeWatchPickerActive) return
  window.__fdeWatchPickerActive = true

  const hint = document.createElement('div')
  hint.id = '__fde-watch-picker-hint'
  hint.textContent = '哨塔：点击要监控的区域，ESC 取消'
  Object.assign(hint.style, {
    position: 'fixed', zIndex: '2147483647', top: '16px', left: '50%', transform: 'translateX(-50%)',
    padding: '10px 16px', border: '1px solid #d6ff4b', borderRadius: '3px', background: '#101510',
    color: '#e8eee9', boxShadow: '0 8px 30px rgba(0,0,0,.45)', font: '13px/1.4 sans-serif', pointerEvents: 'none',
  })

  const box = document.createElement('div')
  Object.assign(box.style, {
    position: 'fixed', zIndex: '2147483646', border: '2px solid #d6ff4b', background: 'rgba(214,255,75,.12)',
    pointerEvents: 'none', display: 'none', transition: 'all 30ms linear',
  })

  function escapeXPath(value) {
    if (!value.includes("'")) return `'${value}'`
    if (!value.includes('"')) return `"${value}"`
    return `concat(${value.split('"').map((part) => `'${part}'`).join(',\'"\',')})`
  }

  function elementXPath(element) {
    if (element.id) {
      const idSelector = `//*[@id=${escapeXPath(element.id)}]`
      if (document.querySelectorAll(`[id="${CSS.escape(element.id)}"]`).length === 1) return idSelector
    }
    const parts = []
    let current = element
    while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.documentElement) {
      let index = 1
      let sibling = current.previousElementSibling
      while (sibling) {
        if (sibling.tagName === current.tagName) index++
        sibling = sibling.previousElementSibling
      }
      parts.unshift(`${current.tagName.toLowerCase()}[${index}]`)
      current = current.parentElement
    }
    parts.unshift('html')
    return `/${parts.join('/')}`
  }

  function describe(element) {
    const text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()
    const id = element.id ? `#${element.id}` : ''
    const classes = typeof element.className === 'string'
      ? element.className.split(/\s+/).filter(Boolean).slice(0, 2).map((name) => `.${name}`).join('')
      : ''
    return `${element.tagName.toLowerCase()}${id}${classes}${text ? ` · ${text.slice(0, 40)}` : ''}`
  }

  function cleanup() {
    hint.remove()
    box.remove()
    window.__fdeWatchPickerActive = false
    document.removeEventListener('mousemove', onMove, true)
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('keydown', onKeydown, true)
  }

  function onMove(event) {
    const element = event.target
    if (!(element instanceof Element)) return
    const rect = element.getBoundingClientRect()
    Object.assign(box.style, {
      display: 'block', left: `${rect.left}px`, top: `${rect.top}px`,
      width: `${rect.width}px`, height: `${rect.height}px`,
    })
  }

  function onClick(event) {
    event.preventDefault()
    event.stopPropagation()
    const element = event.target
    if (!(element instanceof Element)) return
    const selection = {
      selector: elementXPath(element),
      selectorType: 'xpath',
      label: describe(element),
      text: (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      selectedAt: new Date().toISOString(),
    }
    cleanup()
    browser.runtime.sendMessage({ type: 'element-selected', selection }).catch(() => {})
  }

  function onKeydown(event) {
    if (event.key === 'Escape') cleanup()
  }

  document.documentElement.append(hint, box)
  document.addEventListener('mousemove', onMove, true)
  document.addEventListener('click', onClick, true)
  document.addEventListener('keydown', onKeydown, true)
})()
