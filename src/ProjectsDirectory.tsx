import { useEffect, useRef, useState } from 'react'
import { organizationProjectsSchema, projectContributorsSchema } from './api'
import type { OrganizationProject } from './api'
import { EmptyState, Result, Skeleton } from './Feedback'
import { initials } from './identity'
import { readableLabel } from './labels'
import { useDraft, useHistoryState, usePageTitle, usePaging } from './navigation'
import Pager from './Pager'
import { useResource } from './useResource'

const pageSize = 25
type Sort = 'project' | 'contributors' | 'events'

export function ContributorList({ contributors }: { contributors: OrganizationProject['contributors'] }) {
  return <ul className="project-people">{contributors.map(person => <li key={person.id}><a className="person-link" href={`/persons/${person.id}`}><span className="avatar" aria-hidden="true">{initials(person.display_name || '?')}</span><span><span className="person-name">{person.display_name || person.id}</span><small>{person.event_count.toLocaleString()} recorded {person.event_count === 1 ? 'event' : 'events'}</small></span></a></li>)}</ul>
}

export function AllContributors({ project }: { project: OrganizationProject }) {
  const [cursors, setCursors] = useState<string[]>([])
  const params = new URLSearchParams({ forge: project.forge, project: project.project, limit: String(pageSize) })
  if (cursors.length) params.set('cursor', cursors[cursors.length - 1])
  const resource = useResource(`/api/projects/contributors?${params}`, projectContributorsSchema)
  return <Result {...resource} loading={<Skeleton label="Loading contributors..." />}>{data => <>
    <ContributorList contributors={data.data} />
    {(cursors.length > 0 || data.page.has_more) && <Pager page={data.page} cursors={cursors} setCursors={setCursors} label="Contributor pagination" />}
  </>}</Result>
}

export default function ProjectsDirectory() {
  const [query, setQuery] = useHistoryState('organization-query', '')
  const [input, setInput] = useDraft(query)
  const [sort, setSort] = useHistoryState<Sort>('organization-sort', 'contributors')
  const [ascending, setAscending] = useHistoryState('organization-ascending', false)
  const [cursors, setCursors] = usePaging('organization-page', JSON.stringify([query, sort, ascending]))
  usePageTitle('Projects')
  const [selected, setSelected] = useState<OrganizationProject>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (selected) dialog.current?.showModal()
  }, [selected])
  const params = new URLSearchParams({ sort, order: ascending ? 'asc' : 'desc', limit: String(pageSize) })
  if (query) params.set('q', query)
  if (cursors.length) params.set('cursor', cursors[cursors.length - 1])
  const { result, previous, retry } = useResource(`/api/projects?${params}`, organizationProjectsSchema)
  // Keep the last page in place while the next one loads, so controls keep focus.
  const loading = result.status === 'loading'
  const data = result.status === 'ready' ? result.data : loading ? previous : undefined
  function changeSort(column: Sort) {
    setAscending(column === sort ? !ascending : column === 'project')
    setSort(column)
  }
  function sortHeader(column: Sort, label: string) {
    return <th className={column === 'events' ? 'numeric' : undefined} aria-sort={sort === column ? ascending ? 'ascending' : 'descending' : 'none'}>
      <button className="sort-button" onClick={() => changeSort(column)}>{label}<span aria-hidden="true">{sort === column ? ascending ? ' ↑' : ' ↓' : ' ↕'}</span></button>
    </th>
  }
  return <section className="panel">
    <p className="eyebrow">Your organization's footprint</p>
    <h1>Projects</h1>
    <p className="muted">The projects your people support, across all recorded history. Collection gaps may mean missing projects or contributors.</p>
    <form className="toolbar" onSubmit={event => { event.preventDefault(); setCursors([]); setQuery(input.trim()) }}>
      <label>Find a project or contributor<input type="search" maxLength={100} value={input} onChange={event => setInput(event.target.value)} /></label>
      <button type="submit">Search</button>
      <span className="muted" role="status">{loading ? data && 'Loading projects...' : data && `${data.page.total.toLocaleString()} ${data.page.total === 1 ? 'project' : 'projects'}${query ? ' matching your search' : ' recorded'}`}</span>
    </form>
    <p className="section-hint">Select a project to explore its contributors. Sort using the column headings. An event shared by several employees counts once per project. Event counts are not commit totals.</p>
    {result.status === 'error' && <div role="alert"><p>{result.message}</p><button onClick={retry}>Retry</button></div>}
    {loading && !data && <Skeleton label="Loading projects..." />}
    {data && <div aria-busy={loading}>
      {data.data.length === 0 ? <EmptyState title={query ? 'No projects match this search.' : 'No contributed projects recorded yet.'}>{query ? 'Try another project or contributor name.' : 'Projects will appear as employee contributions are collected.'}</EmptyState> : <div className="table-scroll">
        <table className="projects-directory"><caption className="sr-only">Organization projects and employee contributors</caption>
          <thead><tr>{sortHeader('project', 'Project')}{sortHeader('contributors', 'Employee contributors')}{sortHeader('events', 'Recorded events')}</tr></thead>
          <tbody>{data.data.map(project => {
            const hidden = project.contributor_count - project.contributors.length
            return <tr key={`${project.forge}/${project.project}`}>
              <td className="project-name"><button className="project-open" onClick={() => setSelected(project)}>{project.project}</button><small>{readableLabel(project.forge)}</small></td>
              <td><span className="contributor-count">{project.contributor_count.toLocaleString()} {project.contributor_count === 1 ? 'employee' : 'employees'}</span><ul className="project-contributors">{project.contributors.map(person => <li key={person.id}><a href={`/persons/${person.id}`}><span className="avatar" aria-hidden="true">{initials(person.display_name || '?')}</span>{person.display_name || person.id}</a></li>)}
                {hidden > 0 && <li><button className="project-open" onClick={() => setSelected(project)}>and {hidden.toLocaleString()} more</button></li>}</ul></td>
              <td className="numeric">{project.event_count.toLocaleString()}</td>
            </tr>
          })}</tbody>
        </table>
      </div>}
      {(cursors.length > 0 || data.page.has_more) && <Pager page={data.page} cursors={cursors} pages={Math.ceil(data.page.total / pageSize)} label="Project pagination" setCursors={next => { if (!loading) setCursors(next) }} />}
    </div>}
    <dialog className="coverage-dialog project-dialog" ref={dialog} aria-labelledby="project-dialog-title" onClose={() => setSelected(undefined)}>
      <div className="section-heading"><h2 id="project-dialog-title">{selected?.project}</h2><button className="secondary" onClick={() => dialog.current?.close()}>Close</button></div>
      {selected && <>
        <p className="section-hint">{selected.contributor_count.toLocaleString()} employee {selected.contributor_count === 1 ? 'contributor' : 'contributors'} on {readableLabel(selected.forge)} across all recorded history, most recorded events first. Event counts depend on collection coverage and do not measure performance.</p>
        {selected.contributors.length < selected.contributor_count ? <AllContributors project={selected} /> : <ContributorList contributors={selected.contributors} />}
      </>}
    </dialog>
  </section>
}
