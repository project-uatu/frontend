import { expect, it, vi } from 'vitest'
import { recoverFromMissingChunks } from './chunkRecovery'

it('reloads once for missing chunks and allows recovery from a later release', () => {
  vi.useFakeTimers()
  try {
    sessionStorage.clear()
    const reload = vi.fn()
    recoverFromMissingChunks(reload)
    window.dispatchEvent(new Event('vite:preloadError'))
    window.dispatchEvent(new Event('vite:preloadError'))
    expect(reload).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60000)
    window.dispatchEvent(new Event('vite:preloadError'))
    expect(reload).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})
