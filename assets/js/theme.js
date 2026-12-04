(() => {
  const root = document.documentElement
  const key = 'greada-theme'

  try {
    if (localStorage.getItem(key) === 'light') root.dataset.theme = 'light'
  } catch {
    // The switch still works for the current page if storage is unavailable.
  }

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('#theme-toggle')

    function updateButton() {
      const light = root.dataset.theme === 'light'
      const icon = light
        ? '<path d="M20.9 13.4A9 9 0 0 1 10.6 3.1a9 9 0 1 0 10.3 10.3Z"/>'
        : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>'
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>'
      button.setAttribute('aria-label', light ? '切换到深色主题' : '切换到浅色主题')
    }

    button.addEventListener('click', () => {
      root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'
      try {
        localStorage.setItem(key, root.dataset.theme)
      } catch {
        // Storage is optional.
      }
      updateButton()
    })
    updateButton()
    button.hidden = false
  })
})()
