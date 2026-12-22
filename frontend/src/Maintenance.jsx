import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import useFeed from './useFeed'
import { api } from './api'
import { fields, filters, labels } from './maintenanceData'

const root = '/api/maintenance'
const bar = 'd-flex flex-wrap align-items-center gap-2'
const button = 'btn btn-outline-primary'
const primary = 'btn btn-primary'
const types = ['preventive', 'corrective']
const priorities = ['low', 'medium', 'high', 'critical']
const states = ['scheduled', 'in_progress', 'awaiting_verification', 'verified', 'cancelled']
const dateInput = value => value?.replace(' ', 'T').replace('Z', '') || ''

function Pager({ page, pages, change }) {
  if (pages <= 1) return null
  return <div className={bar + ' my-2'}>
    <button type="button" className={button} disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    Page {page} of {pages}
    <button type="button" className={button} disabled={page >= pages} onClick={() => change(page + 1)}>Next</button>
  </div>
}

function Select({ label, name, choices, value, all }) {
  return <label>{label}<select className="form-select" name={name} defaultValue={value || ''}>
    {all && <option value="">All</option>}
    {choices.map(item => <option key={item} value={item}>{labels[item] || item}</option>)}
  </select></label>
}

function Picker({ label, name, kind, device, initial, required, onChange }) {
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const [chosen, setChosen] = useState(initial)
  const params = new URLSearchParams({kind, page, search:term})
  if (device) params.set('device_id', device)
  const data = useFeed(root + '/options?' + params)
  const items = data?.items || []
  const options = chosen && !items.some(item => item.id === chosen.id) ? [chosen, ...items] : items
  return <div className="p-2 border rounded">
    <label className="d-block">Search {kind}<input className="form-control" maxLength={150} value={term}
      onChange={e => {setTerm(e.target.value); setPage(1)}}/></label>
    <label className="d-block">{label}<select className="form-select" name={name} required={required} value={chosen?.id || ''}
      onChange={e => {
        const item = options.find(row => row.id === Number(e.target.value))
        setChosen(item)
        onChange?.(item?.id)
      }}>
      <option value="">{required ? 'Choose…' : 'None'}</option>
      {options.map(item => <option value={item.id} key={item.id}>{item.name || item.reference} #{item.id}</option>)}
    </select></label>
    {!data && <small role="status">{data === null ? 'Options unavailable' : 'Loading…'}</small>}
    <Pager page={page} pages={data?.pages || 1} change={setPage}/>
  </div>
}

function Plan({ record }) {
  const [device, setDevice] = useState(record?.device_id)
  return <>
    <label className="d-block">Title<input name="title" className="form-control" defaultValue={record?.title} required maxLength={150}/></label>
    <label className="d-block">Description<textarea name="description" className="form-control" defaultValue={record?.description} required maxLength={2000}/></label>
    <div className={bar}>
      <Select name="type" label="Type" choices={types} value={record?.type}/>
      <Select name="priority" label="Priority" choices={priorities} value={record?.priority || 'medium'}/>
      {['start','end'].map(part => <label key={part}>Planned {part} (UTC)
        <input type="datetime-local" step="1" name={'planned_' + part} className="form-control" required defaultValue={dateInput(record?.['planned_' + part])}/>
      </label>)}
    </div>
    <div className="row row-cols-1 row-cols-lg-3 g-2">
      <div className="col"><Picker kind="devices" label="Device" name="device_id" required onChange={setDevice}
        initial={record && {id:record.device_id, name:record.device}}/></div>
      {!record && <div className="col"><Picker kind="staff" label="Technician" name="assignee_id"/></div>}
      {device ? <div className="col"><Picker kind="incidents" key={device} label="Related incident" name="incident_id"
        device={device} initial={device === record?.device_id && record.incident}/></div> : <input type="hidden" name="incident_id" value=""/>}
    </div>
  </>
}

function Editor({ action, record, close, saved }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const note = {comment:'Comment', complete:'Outcome', return:'Reason for return', cancel:'Cancellation reason'}[action]
  async function submit(event) {
    event.preventDefault()
    const body = fields(new FormData(event.currentTarget))
    if (action === 'cancel') {
      if (!window.confirm('Cancel ' + record.reference + ' and retain its history?')) return
      body.confirmed = true
    }
    setBusy(true)
    try {
      const response = record ? await api.patch(root + '/' + record.id, {...body, action, revision:record.revision}) : await api.post(root, body)
      saved(response.data.id)
    } catch (err) {
      const {status, data} = err.response || {}
      if ([401,419].includes(status)) return window.location.replace('/login')
      if ([403,404].includes(status)) return window.location.replace('/maintenance')
      setError(status === 422 ? Object.values(data.errors || {}).flat().join(' ') || 'Check the fields.' :
        status === 409 ? data.message + ' Close and reload before retrying.' :
        status === 429 ? 'Too many requests. Wait a minute and retry.' : 'Unable to save. Check your connection.')
      setBusy(false)
    }
  }
  return <form className="tile mb-3" onSubmit={submit} autoComplete="off">
    <fieldset disabled={busy} className="d-grid gap-3">
      <h2>{labels[action]} {record?.reference}</h2>
      <small>Use sanitized notes only. Omit credentials and configuration text.</small>
      {['create','edit'].includes(action) && <Plan record={record}/>}
      {action === 'assign' && <Picker kind="staff" name="assignee_id" label="Technician" required/>}
      {note && <label>{note}<textarea className="form-control" required maxLength={2000} name="note"/></label>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className={bar}><button className={action === 'cancel' ? 'btn btn-danger' : primary}>Confirm {labels[action].toLowerCase()}</button>
        <button type="button" className="btn btn-light" onClick={close}>Close</button></div>
    </fieldset>
  </form>
}

function Summary({ item }) {
  return <div className="text-break">
    <div className={bar}><strong>{item.reference}</strong>
      <span className={'badge ' + (item.state === 'verified' ? 'text-bg-success' : 'text-bg-secondary')}>{labels[item.state]}</span>
      {item.overdue && <span className="badge text-bg-danger">Overdue</span>}
      {item.type} · {item.priority} priority</div>
    <h2 className="my-2">{item.title}</h2>
    <p className="mb-1">{item.archived ? item.device + ' (archived)' : <Link to={'/devices?id=' + item.device_id}>{item.device} #{item.device_id}</Link>}
      {' · '}{item.assignee || 'Unassigned'}</p>
    <small>{item.planned_start} → {item.planned_end} UTC</small>
  </div>
}

function Detail({ item, select }) {
  return <>
    <section className="tile text-break mb-3">
      <Summary item={item}/>
      <p className="my-3">{item.description}</p>
      {item.incident && <p><Link to={'/incidents?id=' + item.incident.id}>{item.incident.reference}</Link></p>}
      {item.started_at && <p>Started {item.started_at} UTC</p>}
      {item.finished_at && <p>Finished {item.finished_at} UTC by user #{item.submitted_by} · {item.result}</p>}
      {item.verified_at && <p>Verified {item.verified_at} UTC by user #{item.verified_by}</p>}
      <div className={bar}>{item.actions.map(action => <button key={action} className={action === 'cancel' ? 'btn btn-outline-danger' : button}
        onClick={() => select({action, record:item})}>{labels[action]}</button>)}</div>
    </section>
    <section className="tile text-break">
      <h2>Activity history</h2>
      {item.events.map(event => <article key={event.revision} className="border-top py-2">
        <strong>#{event.revision} · {labels[event.action]}</strong> · {event.actor} #{event.actor_id}
        <small className="d-block">{event.created_at} UTC · {event.previous_state && labels[event.previous_state] + ' → '}{labels[event.state]}</small>
        {event.note && <div>{event.note}</div>}
        {Object.entries(event.changes).map(([key,[before,after]]) => <div key={key}>{key.replaceAll('_',' ')} · {before ?? '—'} → {after ?? '—'}</div>)}
      </article>)}
    </section>
  </>
}

function Filter({ params, change }) {
  return <form className="tile mb-3" onSubmit={e => {e.preventDefault(); change(filters(new FormData(e.currentTarget)))}}>
    <div className={bar}>
      <label>Title or reference<input className="form-control" name="search" maxLength={150} defaultValue={params.get('search') || ''}/></label>
      <Select all name="bucket" label="Dashboard group" choices={['upcoming','overdue','in_progress','awaiting_verification']} value={params.get('bucket')}/>
      <button className={primary}>Filter</button><Link to="/maintenance">Reset</Link>
    </div>
    <details className="mt-2"><summary>More filters</summary><div className={bar}>
      <Select all name="state" label="State" choices={states} value={params.get('state')}/>
      <Select all name="priority" label="Priority" choices={priorities} value={params.get('priority')}/>
      <Select all name="type" label="Type" choices={types} value={params.get('type')}/>
      {['device_id','assignee_id'].map(key => <label key={key}>{key === 'device_id' ? 'Device ID' : 'Technician ID'}
        <input type="number" name={key} className="form-control" min="1" defaultValue={params.get(key) || ''}/></label>)}
      {['from','to'].map(key => <label key={key}>{key} (UTC)<input className="form-control" type="datetime-local" step="1" name={key} defaultValue={dateInput(params.get(key))}/></label>)}
    </div></details>
  </form>
}

function Queue({ params, change }) {
  const [editor, setEditor] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const id = params.get('id')
  const page = Number(params.get('page') || 1)
  const path = id ? (/^[1-9][0-9]{0,17}$/.test(id) ? root + '/' + id + '?page=' + page : null) : root + '?' + params
  const data = useFeed(path)
  function reload() {
    setEditor(null)
    setRefresh(n => n + 1)
    window.dispatchEvent(new Event('feed-change'))
  }
  if (!path) return <Link to="/maintenance">Invalid reference. Return to queue</Link>
  if (data === undefined) return <p role="status">Loading maintenance…</p>
  if (!data) return <div className="tile" role="alert">Maintenance unavailable. Check access and session. <Link to="/maintenance">Queue</Link> <button className={button} onClick={() => window.location.reload()}>Reload</button></div>
  return <>
    <div className={bar + ' mb-3'}>
      {id ? <Link to="/maintenance">← Maintenance queue</Link> : data.manage && !editor && <button className={primary} onClick={() => setEditor({action:'create'})}>Schedule work</button>}
      {!editor && <button className={button} onClick={reload}>Refresh</button>}
    </div>
    {editor ? <Editor {...editor} close={reload} saved={key => {reload(); change({id:key})}}/> : id ?
      <Detail item={data} select={setEditor}/> : <>
        <Filter key={refresh} params={params} change={change}/>
        <p role="status">{data.total ? data.total + ' maintenance records' : 'No matching maintenance records.'}</p>
        {data.items.map(item => <section key={item.id} className="tile mb-3">
          <Summary item={item}/><Link className="d-inline-block mt-2" to={'/maintenance?id=' + item.id}>Open {item.reference} →</Link>
        </section>)}
      </>}
    {!editor && <Pager page={page} pages={data.pages} change={next => {const copy = new URLSearchParams(params); copy.set('page', next); change(copy)}}/>}
  </>
}

export default function Maintenance() {
  const [params, change] = useSearchParams()
  return <>
    <h1 className="fs-2 fw-bold">Maintenance</h1>
    <p>All times in UTC. Scheduling leaves monitoring and alerts active.</p>
    <Queue key={params.toString()} params={params} change={change}/>
  </>
}
