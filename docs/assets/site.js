const targets = document.querySelectorAll('.section-heading, .feature-card, .workflow-copy, .code-card, .quick-grid article, .scenario-copy, .scenario-list, .extension-copy, .extension-preview, .page-preview, .closing')

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry, index) => {
      if (!entry.isIntersecting) return
      entry.target.classList.add('visible')
      entry.target.style.animationDelay = `${Math.min(index * 50, 200)}ms`
      observer.unobserve(entry.target)
    })
  }, { threshold: 0.1 })

  targets.forEach((target) => {
    target.classList.add('reveal')
    observer.observe(target)
  })
} else {
  targets.forEach((target) => target.classList.add('visible'))
}

const copyButton = document.querySelector('[data-copy-code]')
if (copyButton) {
  copyButton.addEventListener('click', async () => {
    const code = document.querySelector('.code-card code')?.textContent.trim() || ''
    try {
      await navigator.clipboard.writeText(code)
      copyButton.textContent = '已复制'
    } catch {
      copyButton.textContent = '请手动复制'
    }
    window.setTimeout(() => { copyButton.textContent = '复制' }, 1600)
  })
}
