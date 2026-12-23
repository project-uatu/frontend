const key = 'uatu.chunk-reload'

// A release can replace the chunks an open page refers to. Reload once to pick up the new
// build; if that fails too, ChartBoundary offers a manual reload instead of looping.
export function recoverFromMissingChunks(reload = () => window.location.reload()) {
  window.addEventListener('vite:preloadError', () => {
    try {
      if (Date.now() - Number(sessionStorage.getItem(key)) < 60000) return
      sessionStorage.setItem(key, String(Date.now()))
    } catch {
      console.warn('Automatic reload is unavailable without session storage')
      return
    }
    reload()
  })
}
