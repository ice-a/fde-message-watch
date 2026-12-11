const targets = document.querySelectorAll('.section-head, .capability-grid article, .workflow-copy, .terminal, .quick-grid article, .scenario-title, .scenario-list, .page-preview, .closing')

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry, index) => {
      if (!entry.isIntersecting) return
      entry.target.classList.add('visible')
      entry.target.style.animationDelay = `${Math.min(index * 60, 240)}ms`
      observer.unobserve(entry.target)
    })
  }, { threshold: 0.12 })

  targets.forEach((target) => {
    target.classList.add('reveal')
    observer.observe(target)
  })
} else {
  targets.forEach((target) => target.classList.add('visible'))
}
