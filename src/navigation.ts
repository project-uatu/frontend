import { useEffect, useState } from 'react'
import { clearResources } from './useResource'

export type Visit = { path: string; id: number }
type ViewState = Record<string, unknown>

// The view state on screen. Entries the app has shown always have a state, so a null
// state means the browser just added an entry for a section of the current page.
let viewState: ViewState = {}

function savedState() {
  return window.history.state as ViewState | null
}

function saveState(state: ViewState) {
  viewState = state
  window.history.replaceState(state, '')
}

function internalLink(event: MouseEvent): URL | undefined {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link?.href || link.target || link.hasAttribute('download')) return
  const url = new URL(link.href)
  if (url.origin !== window.location.origin || /^\/(?:auth|api)(?:\/|$)/.test(url.pathname)) return
  return url
}

// Handles ordinary links in the page, so components keep plain anchors and modified
// clicks, new tabs and sign-in keep their browser behavior.
export function useVisit(): Visit {
  const [visit, setVisit] = useState<Visit>(() => ({ path: window.location.pathname, id: 0 }))
  useEffect(() => {
    let path = window.location.pathname
    saveState(savedState() ?? {})
    function show() {
      path = window.location.pathname
      saveState(savedState() ?? {})
      setVisit(current => ({ path, id: current.id + 1 }))
    }
    function follow(event: MouseEvent) {
      const url = internalLink(event)
      if (!url) return
      if (url.pathname === path && url.hash) return
      event.preventDefault()
      if (url.pathname === path) {
        // Following a link to the current page asks for fresh data, as a page load would.
        clearResources()
        window.history.replaceState(null, '', url.pathname)
      } else {
        window.history.pushState(null, '', url.pathname + url.search + url.hash)
      }
      show()
      window.scrollTo(0, 0)
    }
    function traverse() {
      const saved = savedState()
      if (window.location.pathname !== path) show()
      else if (saved === null) saveState(viewState)
      else {
        // Update the values in place, so the page keeps its focus and scroll position.
        viewState = saved
        window.dispatchEvent(new Event('view-restored'))
      }
    }
    document.addEventListener('click', follow)
    window.addEventListener('popstate', traverse)
    return () => {
      document.removeEventListener('click', follow)
      window.removeEventListener('popstate', traverse)
    }
  }, [])
  return visit
}

// Keeps view state with its history entry, so Back, Forward and reload restore it.
export function useHistoryState<T>(name: string, initial: T | (() => T)) {
  function read() {
    const saved = savedState()?.[name] as T | undefined
    return saved !== undefined ? saved : initial instanceof Function ? initial() : initial
  }
  const [value, setValue] = useState<T>(read)
  useEffect(() => {
    const restore = () => setValue(read())
    window.addEventListener('view-restored', restore)
    return () => window.removeEventListener('view-restored', restore)
  })
  return [value, (next: T) => {
    saveState({ ...(savedState() ?? viewState), [name]: next })
    setValue(next)
  }] as const
}

// Text being edited, which starts over from the submitted text whenever that changes.
export function useDraft(submitted: string) {
  const [stored, setDraft] = useState({ submitted, text: submitted })
  let draft = stored
  if (draft.submitted !== submitted) {
    draft = { submitted, text: submitted }
    setDraft(draft)
  }
  return [draft.text, (text: string) => setDraft({ submitted, text })] as const
}

// Returns to the first page whenever the list being paged changes.
export function usePaging(name: string, list: string) {
  const [paging, setPaging] = useHistoryState<{ list: string; cursors: string[] }>(name, { list, cursors: [] })
  const changed = paging.list !== list
  useEffect(() => {
    if (changed) setPaging({ list, cursors: [] })
  })
  return [changed ? [] : paging.cursors, (cursors: string[]) => setPaging({ list, cursors })] as const
}

export function usePageTitle(title: string) {
  useEffect(() => { document.title = `${title} - Uatu` }, [title])
}
