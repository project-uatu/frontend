import { useState } from 'react'
import { organizationProjectsSchema } from './api'
import type { OrganizationProject } from './api'
import { EmptyState, Skeleton } from './Feedback'
import { initials } from './identity'
import { readableLabel } from './labels'
import OrganizationTimeline from './OrganizationTimeline'
import { useDraft, useHistoryState, usePageTitle, usePaging } from './navigation'
import Pager from './Pager'
import { AllContributors, ContributorList } from './ProjectsDirectory'
import { useResource } from './useResource'

const pageSize = 8
const rowHeight = 64
const width = 1100
const projectX = 180
const personX = 880
const forgeColors: Record<string, string> = {
  'github.com': '#4057d6', 'gitlab.com': '#c44b36', 'codeberg.org': '#27856e',
}

type Project = OrganizationProject
type Person = Project['contributors'][number]
type GraphPerson = Person & { totalEvents: number }
type Edge = { key: string; project: Project; person: Person }
type Graph = { people: GraphPerson[]; edges: Edge[] }

function projectKey(project: Project) {
  return JSON.stringify([project.forge, project.project])
}

function short(value: string, length: number) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value
}

function forgeColor(forge: string) {
  return forgeColors[forge] ?? '#65718a'
}

function makeGraph(projects: Project[]): Graph {
  const people = new Map<string, GraphPerson>()
  const edges: Edge[] = []
  for (const project of projects) {
    for (const person of project.contributors) {
      const previous = people.get(person.id)
      people.set(person.id, {
        ...person,
        display_name: person.display_name ?? previous?.display_name,
        totalEvents: (previous?.totalEvents ?? 0) + person.event_count,
      })
      edges.push({ key: `${projectKey(project)}/${person.id}`, project, person })
    }
  }
  return {
    people: [...people.values()].sort((a, b) => b.totalEvents - a.totalEvents || (a.display_name ?? a.id).localeCompare(b.display_name ?? b.id)),
    edges,
  }
}

function RelationshipMatrix({ projects, graph }: { projects: Project[]; graph: Graph }) {
  const counts = new Map(graph.edges.map(edge => [`${projectKey(edge.project)}|${edge.person.id}`, edge.person.event_count]))
  return <div className="table-scroll"><table className="relationship-matrix">
    <caption>People and project relationships on this page. Cells show recorded events for returned top-contributor relationships. A dash means the relationship is not present in this preview, not necessarily zero activity.</caption>
    <thead><tr><th scope="col">Person</th>{projects.map(project => <th scope="col" key={projectKey(project)} title={`${project.forge} / ${project.project}`}><span>{short(project.project, 18)}</span><small>{readableLabel(project.forge)}</small></th>)}</tr></thead>
    <tbody>{graph.people.map(person => <tr key={person.id}>
      <th scope="row"><a href={`/persons/${person.id}`}>{person.display_name || person.id}</a></th>
      {projects.map(project => {
        const count = counts.get(`${projectKey(project)}|${person.id}`)
        return <td className="numeric" key={projectKey(project)}>{count === undefined ? <span className="muted" title="Not present in the top-contributor preview">—</span> : count.toLocaleString()}</td>
      })}</tr>)}
    </tbody>
  </table></div>
}

function ConnectionGraph({ projects }: { projects: Project[] }) {
  const graph = makeGraph(projects)
  const height = Math.max(180, Math.max(projects.length, graph.people.length) * rowHeight + 40)
  const yFor = (index: number, count: number) => 20 + (height - count * rowHeight) / 2 + index * rowHeight + rowHeight / 2
  const projectPositions = new Map(projects.map((project, index) => [projectKey(project), yFor(index, projects.length)]))
  const personPositions = new Map(graph.people.map((person, index) => [person.id, yFor(index, graph.people.length)]))
  return <>
    <div className="map-canvas"><svg className="organization-map-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Selected project and its top contributors">
      <title>Focused people and project connections</title>
      <g className="map-edges">{graph.edges.map(edge => <line key={edge.key} className="map-edge" data-forge={edge.project.forge} x1={projectX + 16} y1={projectPositions.get(projectKey(edge.project))} x2={personX - 16} y2={personPositions.get(edge.person.id)} strokeWidth={1 + Math.min(2, edge.person.event_count / 10)}><title>{edge.project.project} ↔ {edge.person.display_name || edge.person.id}: {edge.person.event_count} recorded events</title></line>)}</g>
      <g className="map-project-nodes">{projects.map(project => {
        const y = projectPositions.get(projectKey(project))!
        return <g key={projectKey(project)}><circle className="map-project-node" cx={projectX} cy={y} r={15} fill={forgeColor(project.forge)} /><text className="map-node-mark" x={projectX} y={y + 4} textAnchor="middle">{project.project.charAt(0).toUpperCase()}</text><text className="map-node-label" x={projectX + 25} y={y + 5}>{short(project.project, 30)}</text><title>{readableLabel(project.forge)} / {project.project}</title></g>
      })}</g>
      <g className="map-person-nodes">{graph.people.map(person => {
        const y = personPositions.get(person.id)!
        return <g key={person.id}><circle className="map-person-node" cx={personX} cy={y} r={17} /><text className="map-node-mark" x={personX} y={y + 4} textAnchor="middle">{initials(person.display_name || '?')}</text><text className="map-node-label" x={personX + 25} y={y + 5}>{short(person.display_name || person.id, 24)}</text><title>{person.display_name || person.id}: {person.totalEvents.toLocaleString()} events on this page</title></g>
      })}</g>
    </svg></div>
    <div className="map-legend" aria-label="Map legend">
      <span><i aria-hidden="true" style={{ background: forgeColors['github.com'] }} />GitHub</span>
      <span><i aria-hidden="true" style={{ background: forgeColors['gitlab.com'] }} />GitLab</span>
      <span><i aria-hidden="true" style={{ background: forgeColors['codeberg.org'] }} />Codeberg</span>
      <span>Line width = recorded events on the project</span>
    </div>
  </>
}

export default function OrganizationMap() {
  const [query, setQuery] = useHistoryState('organization-map-query', '')
  const [input, setInput] = useDraft(query)
  const [cursors, setCursors] = usePaging('organization-map-page', query)
  const [selectedKey, setSelectedKey] = useState<string>()
  const [showAllKey, setShowAllKey] = useState<string>()
  usePageTitle('Organization insights')
  const params = new URLSearchParams({ sort: 'contributors', order: 'desc', limit: String(pageSize) })
  if (query) params.set('q', query)
  if (cursors.length) params.set('cursor', cursors[cursors.length - 1])
  const { result, previous, retry } = useResource(`/api/projects?${params}`, organizationProjectsSchema)
  const loading = result.status === 'loading'
  const data = result.status === 'ready' ? result.data : loading ? previous : undefined
  const projects = data?.data ?? []
  const graph = makeGraph(projects)
  const selected = projects.find(project => projectKey(project) === selectedKey) ?? projects[0]
  const selectedKeyActual = selected ? projectKey(selected) : undefined
  const showAll = selectedKeyActual !== undefined && showAllKey === selectedKeyActual
  const focusedGraph = makeGraph(selected ? [selected] : [])
  const pageEvents = projects.reduce((total, project) => total + project.event_count, 0)

  function selectProject(project: Project) {
    setSelectedKey(projectKey(project))
    setShowAllKey(undefined)
  }

  return <section className="panel organization-map">
    <p className="eyebrow">Organization connections</p><h1>Organization insights</h1>
    <p className="muted">Explore recorded organization activity and how tracked people connect to projects.</p>
    <OrganizationTimeline />
    <form className="toolbar" onSubmit={event => { event.preventDefault(); setCursors([]); setQuery(input.trim()); setShowAllKey(undefined) }}>
      <label>Find a project or contributor<input type="search" maxLength={100} value={input} onChange={event => setInput(event.target.value)} /></label>
      <button type="submit">Search</button>
      <span className="muted" role="status">{loading ? data && 'Loading map...' : data && `${data.page.total.toLocaleString()} ${data.page.total === 1 ? 'project' : 'projects'}${query ? ' matching your search' : ' recorded'}`}</span>
    </form>
    <p className="section-hint">Preview: up to {pageSize} projects per page and the top contributors returned by the backend (up to ten per project). Select a project for its details and focused map. Recorded events are not commit totals; collection gaps may apply.</p>
    {result.status === 'error' && <div role="alert"><p>{result.message}</p><button onClick={retry}>Retry</button></div>}
    {loading && !data && <Skeleton label="Loading organization insights..." />}
    {data && <div aria-busy={loading}>
      {projects.length === 0 ? <EmptyState title={query ? 'No projects match this search.' : 'No contributed projects recorded yet.'}>{query ? 'Try another project or contributor name.' : 'Projects will appear as contributions are collected.'}</EmptyState> : <>
        <div className="map-summary" aria-label="Map summary">
          <span><strong>{data.page.total.toLocaleString()}</strong> projects{query ? ' matching' : ' recorded'}</span>
          <span><strong>{pageEvents.toLocaleString()}</strong> events on this page</span>
          <span><strong>{graph.people.length.toLocaleString()}</strong> contributors shown on this page</span>
        </div>
        <div className="map-project-picker" aria-label="Choose a project">
          {projects.map(project => {
            const key = projectKey(project)
            const isSelected = selected !== undefined && key === projectKey(selected)
            return <button key={key} className={isSelected ? 'selected' : undefined} aria-pressed={isSelected} aria-label={`${project.project} on ${readableLabel(project.forge)}`} title={`${project.forge} / ${project.project}`} onClick={() => selectProject(project)}>{short(project.project, 28)}<small>{readableLabel(project.forge)}</small></button>
          })}
        </div>
        <section className="relationship-overview" aria-labelledby="relationship-matrix-title">
          <div className="section-heading"><h2 id="relationship-matrix-title">Relationship matrix</h2><span className="muted">Top-contributor preview</span></div>
          <RelationshipMatrix projects={projects} graph={graph} />
        </section>
        <div className="map-layout">
          <div><div className="section-heading"><h2>Focused connection map</h2></div><ConnectionGraph projects={selected ? [selected] : []} /></div>
          {selected && <aside className="map-detail" aria-label="Selected project details">
            <p className="eyebrow">Selected project</p><h2>{selected.project}</h2>
            <p className="muted">{readableLabel(selected.forge)} · {selected.event_count.toLocaleString()} recorded {selected.event_count === 1 ? 'event' : 'events'} · {selected.contributor_count.toLocaleString()} {selected.contributor_count === 1 ? 'contributor' : 'contributors'}</p>
            {showAll ? <AllContributors key={selectedKeyActual} project={selected} /> : <ContributorList contributors={selected.contributors} />}
            {selected.contributor_count > selected.contributors.length && <button className="secondary" onClick={() => setShowAllKey(showAll ? undefined : selectedKeyActual)}>{showAll ? 'Show preview' : `View all ${selected.contributor_count.toLocaleString()} contributors`}</button>}
          </aside>}
        </div>
        <details className="map-data"><summary>View focused connection data as a table</summary><div className="table-scroll"><table>
          <caption className="sr-only">Selected project and contributor relationships</caption>
          <thead><tr><th>Project</th><th>Contributor</th><th className="numeric">Recorded events</th></tr></thead>
          <tbody>{focusedGraph.edges.map(edge => <tr key={edge.key}><td>{edge.project.project}<small>{readableLabel(edge.project.forge)}</small></td><td><a href={`/persons/${edge.person.id}`}>{edge.person.display_name || edge.person.id}</a></td><td className="numeric">{edge.person.event_count.toLocaleString()}</td></tr>)}</tbody>
        </table></div></details>
      </>}
      {(cursors.length > 0 || data.page.has_more) && <Pager page={data.page} cursors={cursors} pages={Math.ceil(data.page.total / pageSize)} label="Organization map pagination" setCursors={next => { if (!loading) { setShowAllKey(undefined); setCursors(next) } }} />}
    </div>}
  </section>
}
