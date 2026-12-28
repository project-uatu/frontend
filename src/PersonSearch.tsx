import { useState } from 'react'
import { personSummarySchema } from './api'
import type { PersonSummary } from './api'
import { EmptyState, Result, Skeleton } from './Feedback'
import { useResource } from './useResource'

export default function PersonSearch({ onSelect, selected, allowNew = false, onNew, excludePersonId }: {
  onSelect: (person: PersonSummary) => void
  selected?: PersonSummary
  allowNew?: boolean
  onNew?: () => void
  excludePersonId?: string
}) {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const params = new URLSearchParams({ limit: '10' })
  if (query) params.set('q', query)
  const resource = useResource(`/api/persons?${params}`, personSummarySchema)
  return <div className="person-search">
    <div className="toolbar" role="search">
      <label>Find a person<input type="search" maxLength={100} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setQuery(input.trim()) } }} /></label>
      <button type="button" onClick={() => setQuery(input.trim())}>Search</button>
    </div>
    {selected && <p className="muted">Selected: <strong>{selected.display_name || selected.id}</strong></p>}
    <Result {...resource} loading={<Skeleton label="Loading people..." />}>{data => {
      const people = data.data.filter(person => person.id !== excludePersonId)
      return people.length === 0
        ? <EmptyState title={excludePersonId ? 'No other people found' : 'No people found'}>Try another name.</EmptyState>
        : <ul className="person-search-results">{people.map(person => <li key={person.id}><button type="button" aria-pressed={selected?.id === person.id} onClick={() => onSelect(person)}><span>{person.display_name || person.id}</span><small>{person.id}</small></button></li>)}</ul>
    }}</Result>
    {allowNew && <button type="button" className="secondary" aria-pressed={!selected} onClick={onNew}>Create a new person</button>}
  </div>
}
