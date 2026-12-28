import { useState } from 'react'
import type { z } from 'zod/mini'
import { personSchema } from './api'
import type { PersonSummary, Session } from './api'
import { useIdentityOperation } from './identityOperations'
import PersonSearch from './PersonSearch'

type TrackedPerson = z.infer<typeof personSchema>['data']
type Action = 'claim' | 'rename' | 'merge' | 'split'
type IdentityOperationResult = { operation_id: string; normalizer_version?: number; collection_job_ids?: string[] }

function OperationStatus({ busy, error, result, retry }: { busy: boolean; error: string; result?: IdentityOperationResult; retry: () => unknown }) {
  return <>
    {busy && <p role="status">Submitting identity operation...</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => void retry()}>Retry same operation</button></div>}
    {result && <div role="status"><p>Identity operation accepted. Operation <code>{result.operation_id}</code>. Re-normalization and collection may be pending.</p></div>}
  </>
}

function ClaimForm({ session, person }: { session: Session; person: TrackedPerson }) {
  const operation = useIdentityOperation(session, person.id, 'identity-claims')
  const [kind, setKind] = useState<'login' | 'email' | 'account_id'>('login')
  const [value, setValue] = useState('')
  const [forge, setForge] = useState('github.com')
  const [disposition, setDisposition] = useState<'proposed' | 'rejected' | 'conflict'>('proposed')
  const [evidence, setEvidence] = useState('')
  const [formError, setFormError] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    let evidenceValue: Record<string, unknown> | undefined
    if (evidence.trim()) {
      try {
        const parsed: unknown = JSON.parse(evidence)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error()
        evidenceValue = parsed as Record<string, unknown>
      } catch { setFormError('Evidence must be a JSON object.'); return }
    }
    setFormError('')
    const body: Record<string, unknown> = { kind, value, disposition }
    if (kind !== 'email' && forge) body.forge = forge
    if (evidenceValue) body.evidence = evidenceValue
    await operation.run(body)
  }
  return <form className="identity-form" onSubmit={submit}>
    <h3>Submit identity claim</h3>
    <p className="muted">Record proposed or conflicting identity evidence without changing the current assignment.</p>
    <fieldset disabled={operation.busy}>
      <label>Identifier type<select value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="login">Login</option><option value="email">Email</option><option value="account_id">Account ID</option></select></label>
      <label>Value<input required maxLength={320} value={value} onChange={event => setValue(event.target.value)} /></label>
      {kind !== 'email' && <label>Forge hostname<input maxLength={253} value={forge} onChange={event => setForge(event.target.value)} /></label>}
      <label>Disposition<select value={disposition} onChange={event => setDisposition(event.target.value as typeof disposition)}><option value="proposed">Proposed</option><option value="rejected">Rejected</option><option value="conflict">Conflict</option></select></label>
      <label>Evidence (optional JSON object)<textarea rows={3} value={evidence} onChange={event => setEvidence(event.target.value)} /></label>
    </fieldset>
    {formError && <p role="alert">{formError}</p>}
    <button type="submit" disabled={operation.busy}>Submit claim</button>
    <OperationStatus {...operation} />
  </form>
}

function RenameForm({ session, person }: { session: Session; person: TrackedPerson }) {
  const operation = useIdentityOperation(session, person.id, 'rename')
  const [forge, setForge] = useState('github.com')
  const [accountId, setAccountId] = useState('')
  const [login, setLogin] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    await operation.run({ forge, account_id: accountId, login })
  }
  return <form className="identity-form" onSubmit={submit}>
    <h3>Rename login</h3><p className="muted">Provide the immutable account ID and its new login. The old login is retained as an alias.</p>
    <fieldset disabled={operation.busy}>
      <label>Forge hostname<input required maxLength={253} value={forge} onChange={event => setForge(event.target.value)} /></label>
      <label>Account ID<input required maxLength={128} value={accountId} onChange={event => setAccountId(event.target.value)} /></label>
      <label>New login<input required maxLength={255} value={login} onChange={event => setLogin(event.target.value)} /></label>
    </fieldset>
    <button type="submit" disabled={operation.busy}>Submit rename</button>
    <OperationStatus {...operation} />
  </form>
}

function MergeForm({ session, person }: { session: Session; person: TrackedPerson }) {
  const operation = useIdentityOperation(session, person.id, 'merge')
  const [target, setTarget] = useState<PersonSummary>()
  const [formError, setFormError] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!target) { setFormError('Choose a target person.'); return }
    setFormError('')
    await operation.run({ target_person_id: target.id })
  }
  return <form className="identity-form" onSubmit={submit}>
    <h3>Merge person</h3><p className="muted">Merge this person into an existing target. Raw evidence is preserved, and re-normalization is queued.</p>
    <PersonSearch onSelect={setTarget} selected={target} excludePersonId={person.id} />
    {formError && <p role="alert">{formError}</p>}
    <button type="submit" disabled={operation.busy}>Merge into selected person</button>
    <OperationStatus {...operation} />
  </form>
}

type SplitKey = { kind: 'login' | 'email' | 'account_id'; value: string; forge: string }

function SplitForm({ session, person }: { session: Session; person: TrackedPerson }) {
  const operation = useIdentityOperation(session, person.id, 'split')
  const [keys, setKeys] = useState<SplitKey[]>([{ kind: 'login', value: '', forge: 'github.com' }])
  const [target, setTarget] = useState<PersonSummary>()
  const [targetMode, setTargetMode] = useState<'existing' | 'new'>('new')
  const [displayName, setDisplayName] = useState('')
  const [formError, setFormError] = useState('')
  function updateKey(index: number, values: Partial<SplitKey>) {
    setKeys(current => current.map((key, position) => position === index ? { ...key, ...values } : key))
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const selectedKeys = keys.filter(key => key.value.trim())
    if (selectedKeys.length === 0) { setFormError('Enter at least one identity key to split.'); return }
    if (targetMode === 'existing' && !target) { setFormError('Choose a target person or create a new person.'); return }
    setFormError('')
    const body: Record<string, unknown> = { keys: selectedKeys.map(key => ({ kind: key.kind, value: key.value, ...(key.kind !== 'email' && key.forge ? { forge: key.forge } : {}) })) }
    if (targetMode === 'existing' && target) body.target_person_id = target.id
    else if (displayName) body.display_name = displayName
    await operation.run(body)
  }
  return <form className="identity-form" onSubmit={submit}>
    <h3>Split identities</h3><p className="muted">Enter the identity keys to move. The API does not list raw identity keys, so provide them explicitly.</p>
    {keys.map((key, index) => <fieldset key={index} disabled={operation.busy}>
      <legend>Identity key {index + 1}</legend>
      <label>Identifier type<select value={key.kind} onChange={event => updateKey(index, { kind: event.target.value as SplitKey['kind'] })}><option value="login">Login</option><option value="email">Email</option><option value="account_id">Account ID</option></select></label>
      <label>Value<input maxLength={320} value={key.value} onChange={event => updateKey(index, { value: event.target.value })} /></label>
      {key.kind !== 'email' && <label>Forge hostname<input maxLength={253} value={key.forge} onChange={event => updateKey(index, { forge: event.target.value })} /></label>}
      {keys.length > 1 && <button type="button" className="secondary" onClick={() => setKeys(current => current.filter((_, position) => position !== index))}>Remove key</button>}
    </fieldset>)}
    <button type="button" className="secondary" onClick={() => setKeys(current => [...current, { kind: 'login', value: '', forge: 'github.com' }])}>Add identity key</button>
    <PersonSearch allowNew excludePersonId={person.id} onNew={() => { setTarget(undefined); setTargetMode('new') }} onSelect={person => { setTarget(person); setTargetMode('existing') }} selected={target} />
    {targetMode === 'new' && <label>New person display name (optional)<input maxLength={200} value={displayName} onChange={event => setDisplayName(event.target.value)} /></label>}
    {formError && <p role="alert">{formError}</p>}
    <button type="submit" disabled={operation.busy}>Submit split</button>
    <OperationStatus {...operation} />
  </form>
}

const actions: { id: Action; label: string }[] = [
  { id: 'claim', label: 'Claim identity' }, { id: 'rename', label: 'Rename login' },
  { id: 'merge', label: 'Merge person' }, { id: 'split', label: 'Split identities' },
]

export default function IdentityAdministration({ session, person }: { session: Session; person: TrackedPerson }) {
  const [action, setAction] = useState<Action>()
  if (session.user.canManageIdentities !== true) return null
  return <section className="panel identity-administration" aria-labelledby="identity-administration-title">
    <div className="section-heading"><div><p className="eyebrow">Administration</p><h2 id="identity-administration-title">Identity administration</h2></div></div>
    <p className="muted">Reconcile forge identities for {person.display_name || person.id}. Identity changes can trigger re-normalization and new collection work.</p>
    <div className="identity-actions" aria-label="Identity operations">{actions.map(item => <button type="button" key={item.id} aria-pressed={action === item.id} onClick={() => setAction(current => current === item.id ? undefined : item.id)}>{item.label}</button>)}</div>
    {action === 'claim' && <ClaimForm session={session} person={person} />}
    {action === 'rename' && <RenameForm session={session} person={person} />}
    {action === 'merge' && <MergeForm session={session} person={person} />}
    {action === 'split' && <SplitForm session={session} person={person} />}
  </section>
}
