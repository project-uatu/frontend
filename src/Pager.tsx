export default function Pager({ page, cursors, setCursors, pages, label = 'Pagination' }: {
  page: { has_more: boolean; next_cursor?: string }
  cursors: string[]
  setCursors: (cursors: string[]) => void
  pages?: number
  label?: string
}) {
  return <nav className="pager" aria-label={label}>
    <button disabled={cursors.length === 0} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
    <span>Page {cursors.length + 1}{pages !== undefined && ` of ${Math.max(pages, cursors.length + 1)}`}</span>
    <button disabled={!page.has_more} onClick={() => {
      if (page.next_cursor) setCursors([...cursors, page.next_cursor])
    }}>Next</button>
  </nav>
}
