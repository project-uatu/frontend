import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useHistoryState, usePaging, useVisit } from './navigation'

function Links() {
  const visit = useVisit()
  return <>
    <output>{visit.path} {visit.id}</output>
    <a href="/projects"><span>Projects</span></a>
    <a href="/projects#people">Section</a>
    <a href="/auth/login">Sign in</a>
    <a href="https://github.com/">External</a>
    <a href="/projects" target="_blank" rel="noreferrer">New tab</a>
  </>
}

it('follows only plain clicks on links to app pages', () => {
  window.scrollTo = vi.fn()
  render(<Links />)
  const followed: boolean[] = []
  // Runs after the app's handler and stops jsdom from attempting a real navigation.
  const record = (event: MouseEvent) => { followed.push(event.defaultPrevented); event.preventDefault() }
  window.addEventListener('click', record)
  try {
    fireEvent.click(screen.getByText('Projects'), { metaKey: true })
    fireEvent.click(screen.getByText('Projects'), { button: 1 })
    for (const name of ['Sign in', 'External', 'New tab']) fireEvent.click(screen.getByText(name))
    expect(followed).toEqual([false, false, false, false, false])
    expect(screen.getByRole('status')).toHaveTextContent('/ 0')
    fireEvent.click(screen.getByText('Projects'))
    expect(screen.getByRole('status')).toHaveTextContent('/projects 1')
    expect(window.location.pathname).toBe('/projects')
    fireEvent.click(screen.getByText('Section'))
    expect(followed).toEqual([false, false, false, false, false, true, false])
    expect(screen.getByRole('status')).toHaveTextContent('/projects 1')
    fireEvent.click(screen.getByText('Projects'))
    expect(screen.getByRole('status')).toHaveTextContent('/projects 2')
  } finally { window.removeEventListener('click', record) }
})

it('restores view state from the history entry and starts fresh on a new one', () => {
  const first = renderHook(() => useHistoryState('sort', 'name'))
  act(() => first.result.current[1]('events'))
  renderHook(() => useHistoryState('query', '')).result.current[1]('alex')
  expect(window.history.state).toEqual({ sort: 'events', query: 'alex' })
  expect(renderHook(() => useHistoryState('sort', 'name')).result.current[0]).toBe('events')
  window.history.pushState(null, '', '/projects')
  expect(renderHook(() => useHistoryState('sort', 'name')).result.current[0]).toBe('name')
})

it('returns to the first page when the list changes', () => {
  const { result, rerender } = renderHook(({ list }) => usePaging('page', list), { initialProps: { list: 'a' } })
  act(() => result.current[1](['next']))
  expect(result.current[0]).toEqual(['next'])
  expect(renderHook(() => usePaging('page', 'a')).result.current[0]).toEqual(['next'])
  rerender({ list: 'b' })
  expect(result.current[0]).toEqual([])
  rerender({ list: 'a' })
  expect(result.current[0]).toEqual([])
  expect(renderHook(() => usePaging('page', 'a')).result.current[0]).toEqual([])
})
