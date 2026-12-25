import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { clearResources } from './useResource'

afterEach(() => {
  cleanup()
  clearResources()
  window.history.replaceState(null, '', '/')
})
