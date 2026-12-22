import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { checkLabel } from './alertData'
import useFeed from './useFeed'

const priorities = { low: 'secondary', medium: 'primary', high: 'warning', critical: 'danger' }
const states = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' }
const endpoint = '/api/incidents'
const buttons = 'd-flex flex-wrap align-items-center gap-2'

function Summary({ item }) {
  return <>
    <div className={buttons}>
      <span className={'badge text-capitalize text-bg-' + priorities[item.priority]}>{item.priority}</span>
      <strong>{states[item.state]}{item.verified_at && ' · Verified'}</strong>
      <small className="text-secondary">{item.reference}</small>
    </div>
    <div className="mt-2">{item.assignee || 'Unassigned'} · {item.alert_id ? 'Alert #' + item.alert_id + ' · ' + checkLabel(item) : 'Manual'}
      {item.device && ' · ' + item.device}{item.archived_at && ' (archived)'}</div>
  </>
}

function Queue({ manager }) {
  const [params, setParams] = useSearchParams()
  const list = useFeed(endpoint + '?' + params)
  function move(page) {
    const next = new URLSearchParams(params)
    next.set('page', page)
    setParams(next)
  }
  return <>
    <div className={buttons + ' justify-content-between mb-3'}>
      <h1 className="fs-2 fw-bold">{manager ? 'Incidents' : 'My incidents'}</h1>
      {manager && <Link className="btn btn-primary" to="?new=1">New incident</Link>}
    </div>
    <section className="tile">
      <form key={params.toString()} className="row g-2 mb-3" onSubmit={e => {
        e.preventDefault()
        setParams(Object.fromEntries([...new FormData(e.currentTarget)].filter(([,value]) => value)))
      }}>
        <div className="col-md"><input name="search" aria-label="Search" className="form-control" maxLength="100" placeholder="Search incidents" defaultValue={params.get('search') || ''}/></div>
        <div className="col-6 col-md-auto"><select name="state" aria-label="State" className="form-select" defaultValue={params.get('state') || ''}>
          <option value="">All states</option>{Object.entries(states).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
        </select></div>
        <div className="col-6 col-md-auto"><select name="priority" aria-label="Priority" className="form-select text-capitalize" defaultValue={params.get('priority') || ''}>
          <option value="">All priorities</option>{Object.keys(priorities).map(p => <option key={p}>{p}</option>)}
        </select></div>
        <div className="col-auto"><button className="btn btn-outline-primary">Search</button></div>
      </form>
      {!list && <p role="status">{list === null ? 'Incidents unavailable.' : 'Loading…'}</p>}
      {list?.total === 0 && <p>No matching incidents.</p>}
      {list?.data.map(item => <article className="border-top py-3 text-break" key={item.id}>
        <h2><Link to={'?id=' + item.id}>{item.title}</Link></h2><Summary item={item}/>
      </article>)}
      {list?.last_page > 1 && <div className={buttons}>
        <button className="btn btn-outline-secondary" disabled={!list.prev_page_url} onClick={() => move(list.current_page-1)}>Previous</button>
        {list.current_page} / {list.last_page}
        <button className="btn btn-outline-secondary" disabled={!list.next_page_url} onClick={() => move(list.current_page+1)}>Next</button>
      </div>}
    </section>
  </>
}

function DetailsForm({ item, options, submit }) {
  return <form onSubmit={submit} className="vstack gap-3 mt-3">
    {options.alert && <strong>Alert #{options.alert.id} · {checkLabel(options.alert)}</strong>}
    <label>Title<input className="form-control" name="title" required maxLength="160" defaultValue={item?.title}/></label>
    <label>Description<textarea className="form-control" rows="4" name="description" required maxLength="5000" defaultValue={item?.description}/></label>
    <label>Priority<select className="form-select text-capitalize" name="priority" defaultValue={item?.priority || 'medium'}>
      {Object.keys(priorities).map(p => <option key={p}>{p}</option>)}
    </select></label>
    {!item && !options.alert && <label>Device<select className="form-select" name="device_id">
      <option value="">None</option>{options.devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select></label>}
    <button className="btn btn-primary align-self-start" value="edit">{item ? 'Save changes' : 'Create incident'}</button>
  </form>
}

function Work({ item, admin, options, submit }) {
  const active = ['open','in_progress'].includes(item.state)
  return <>
    {active && options && <>
      <form onSubmit={submit} className={buttons + ' my-3'}>
        <select aria-label="Support staff" required className="form-select" name="assignee_id" defaultValue="">
          <option value="">Choose support staff</option>
          {options.staff.map(s => <option key={s.id} value={s.id} disabled={item.assignee_id === s.id}>{s.name} (#{s.id})</option>)}
        </select>
        <button className="btn btn-outline-primary" value="assign">{item.assignee_id ? 'Reassign' : 'Assign'}</button>
      </form>
      <details><summary>Edit incident</summary><DetailsForm key={JSON.stringify([item.title,item.description,item.priority])} {...{item, options, submit}}/></details>
    </>}
    <form onSubmit={submit} className="mt-3">
      {item.state === 'open' && <button className="btn btn-primary" value="progress">Start work</button>}
      {admin && item.state === 'resolved' && (item.verified_at ?
        <button className="btn btn-primary" value="close">Close incident</button> :
        <button className="btn btn-primary" value="verify">Verify resolution</button>)}
    </form>
    {(admin || item.state !== 'closed') && <form onSubmit={submit} className="mt-3">
      <label className="w-100">Note<textarea required maxLength="5000" className="form-control" name="note" rows="3"/></label>
      <div className={buttons + ' mt-2'}>
        {item.state !== 'closed' && <button className="btn btn-outline-primary" value="comment">Comment</button>}
        {item.state === 'in_progress' && <button className="btn btn-primary" value="resolve">Resolve with note</button>}
        {admin && !active && <button className="btn btn-outline-danger" value="reopen">Reopen with reason</button>}
      </div>
    </form>}
  </>
}

const events = {
  create: 'Created incident', assign: 'Changed assignment', edit: 'Edited incident',
  comment: 'Commented', progress: 'Started work', resolve: 'Resolved incident',
  verify: 'Verified resolution', close: 'Closed incident', reopen: 'Reopened incident',
}

function Timeline({ entries }) {
  return <section className="tile mt-3"><h2>Timeline</h2>
    {entries.map(row => <article key={row.id} className="border-top py-3">
      <strong>{row.actor} · {events[row.action]}</strong> <small className="text-secondary">{row.created_at} UTC</small>
      {row.note && <div style={{whiteSpace:'pre-wrap'}}>{row.note}</div>}
      {row.action !== 'create' && Object.entries(row.changes).map(([field,[before,after]]) =>
        !['resolution','verified_at'].includes(field) && <div key={field}>
          {field === 'assignee_id' ? 'Staff ID' : field} · {before ?? '—'} → {after ?? '—'}
        </div>)}
    </article>)}
  </section>
}

function Editor({ id, alertId, manager, admin }) {
  const [,navigate] = useSearchParams()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const data = useFeed(id ? endpoint + '/' + encodeURIComponent(id) : null)
  const options = useFeed(manager ? endpoint + '/options' + (alertId ? '?alert_id=' + encodeURIComponent(alertId) : '') : null)
  const item = data?.incident
  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    const body = Object.fromEntries(new FormData(form))
    if (!body.device_id) delete body.device_id
    setBusy(true)
    setError('')
    try {
      if (id) {
        await api.patch(endpoint + '/' + id, { ...body, action: e.nativeEvent.submitter?.value || 'edit' })
        if (body.note || body.assignee_id) form.reset()
      } else {
        const result = await api.post(endpoint, alertId ? {...body, alert_id: alertId} : body)
        navigate({id:result.data.id}, {replace:true})
      }
      window.dispatchEvent(new Event('feed-change'))
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save. Reload and try again.')
    } finally {
      setBusy(false)
    }
  }
  return <div className="text-break">
    <Link to="/incidents">← Incidents</Link>
    <fieldset disabled={busy} className="tile mt-3">
      {id && item ? <>
        <h1 className="fs-3">{item.title}</h1><Summary item={item}/>
        <p className="mt-3" style={{whiteSpace:'pre-wrap'}}>{item.description}</p>
        {item.resolution && <p><strong>Resolution</strong> {item.resolution}</p>}
        <Work {...{ item, admin, submit }} options={manager && options}/>
      </> : !id && manager && options ? <>
        <h1 className="fs-3">New incident</h1><DetailsForm {...{ options, submit }}/>
      </> : <p role="status">{data === null || options === null || (!id && !manager) ? 'Incident unavailable.' : 'Loading…'}</p>}
      {error && <p role="alert" className="alert alert-danger mt-3">{error}</p>}
    </fieldset>
    {item && <Timeline entries={data.timeline}/>}
  </div>
}

export default function Incidents({ role }) {
  const [params] = useSearchParams()
  const manager = ['Administrator','Network Administrator'].includes(role)
  if (params.has('id') && !/^[1-9][0-9]{0,17}$/.test(params.get('id'))) return <p>Invalid incident.</p>
  return params.has('new') || params.get('id') ?
    <Editor key={params.toString()} id={params.get('id')} alertId={params.get('alert')} manager={manager} admin={role === 'Administrator'}/> :
    <Queue manager={manager}/>
}
