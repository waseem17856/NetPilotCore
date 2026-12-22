import { scenarios } from './scenarios'
import { validFinding } from './faultData'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import useFeed from './useFeed'

const rules = {
  repeated: ['Repeated check failure', 'The latest two consecutive checks failed.',
    'Review the last successful check and any open alert.'],
  intermittent: ['Intermittent checks', 'At least three changes in the latest five contiguous checks within 24 hours.',
    'Compare the check times with recorded service or configuration changes.'],
  neighbor: ['Neighbor correlation', 'Both directly connected devices failed twice in succession. Latest failures are at most five minutes apart.',
    'Review shared dependencies. A manual connection shows neither direction nor link health.'],
}

function Work({ items, label }) {
  if (!items.length) return null
  return <div className="mt-2">
    <strong>{label}</strong>
    {items.slice(0, 10).map(item => <div key={item.id}>
      <Link to={'/incidents?id=' + item.id}>{item.reference}</Link> · {item.state.replace('_', ' ')}
    </div>)}
    {items.length > 10 && <Link to="/incidents">More work in Incidents</Link>}
  </div>
}

function Evidence({ device, rule }) {
  const { name, id, samples, interval, alert, linked, manual } = device
  return <section className={rule === 'neighbor' ? 'col-lg-6' : 'col-12'}>
    <div className="rounded-3 bg-body-tertiary p-3 h-100">
      <h3 className="fs-6 fw-bold">{name} #{id}</h3>
      {device.source === 'local' && <p>TCP 443 · {device.address}</p>}
      <div className="small mb-2">Newest first · UTC · gaps under {2 * interval} min</div>
      <ol className="list-unstyled mb-2">
        {samples.map(({ status, checked_at, scenario }, i) => <li key={i} className="d-flex flex-wrap gap-2 align-items-center mb-1">
          <span className={'badge ' + (status === 'offline' ? 'text-bg-danger' : 'text-bg-success')}>
            {status === 'offline' ? 'Failed' : 'Passed'}
          </span>
          <time className="small" dateTime={checked_at.replace(' ', 'T') + 'Z'}>{checked_at}</time>
          {device.source === 'simulated' && scenario && <small>Demo · {scenarios[scenario]?.[0]}</small>}
        </li>)}
      </ol>
      {rule === 'intermittent' && <p>{device.transitions} changes in five checks</p>}
      {alert ? <div><Link to="/alerts">Alert #{alert.id}</Link> · {alert.severity} · {alert.state === 'active' ? 'unacknowledged' : alert.state}</div>
        : <div>No open alert for this series</div>}
      <Work items={linked} label="Linked incident"/>
      <Work items={manual} label="Separate active manual work"/>
    </div>
  </section>
}

function Finding({ row }) {
  const [name, threshold, advice] = rules[row.rule]
  const simulated = row.devices[0].source === 'simulated'
  return <article className="tile mb-3 text-break">
    <div className="d-flex gap-2 flex-wrap align-items-center mb-2">
      <span className={'badge ' + (simulated ? 'text-bg-warning' : 'text-bg-primary')}>
        {simulated ? 'Simulated' : 'Measured TCP 443'}
      </span>
      <h2 className="mb-0">{name}</h2>
    </div>
    <p>{threshold}</p>
    {row.connection && <p><Link to="/topology">Connection #{row.connection}</Link> · Latest failures {row.seconds} seconds apart</p>}
    <div className="row row-cols-1 g-2">
      {row.devices.map(device => <Evidence key={device.id} device={device} rule={row.rule}/>)}
    </div>
    <p className="mt-3 mb-1"><strong>Suggested checks</strong> · {advice} {simulated
      ? 'Simulation can repeat by design. Review the simulation interval.'
      : 'Confirm whether TCP 443 is expected. Connection failures alone cannot establish downtime.'}</p>
    <Link to="/monitoring">Review monitoring history →</Link>
  </article>
}

export default function Faults() {
  const [device, setDevice] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const feed = useFeed('/api/faults?page=' + page + '&' + query)
  function apply(event) {
    event.preventDefault()
    const params = new URLSearchParams()
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (value.trim()) params.set(key, value.trim())
    }
    setQuery(params.toString())
    setPage(1)
  }
  return <>
    <div className="d-flex flex-wrap gap-2 justify-content-between align-items-center">
      <h1 className="fs-2 fw-bold">Fault Detection</h1>
      <button className="btn btn-outline-primary" onClick={() => window.dispatchEvent(new Event('feed-change'))}>Refresh</button>
    </div>
    <p>Stored checks only. Findings indicate patterns and cannot confirm root causes.</p>
    <form className="row g-2 mb-3" onSubmit={apply}>
      <label className="col-12 col-xl-3">Name or IP address
        <input type="search" className="form-control" name="search" maxLength={100}/>
      </label>
      <label className="col-12 col-md">Rule
        <select className="form-select" name="rule"><option value="">All rules</option>
          {Object.entries(rules).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label className="col-12 col-md">Source
        <select className="form-select" name="source"><option value="">All sources</option>
          <option value="simulated">Simulated</option><option value="local">Measured TCP 443</option>
        </select>
      </label>
      <label className="col-12 col-md">Device
        <select value={device} onChange={e => setDevice(e.target.value)} name="device_id" className="form-select"><option value="">All devices</option>
          {device && !feed?.devices?.some?.(d => String(d.id) === device) && <option value={device}>Device #{device}</option>}
          {Array.isArray(feed?.devices) && feed.devices.map(d => <option key={d.id} value={d.id}>{d.name} #{d.id}</option>)}
        </select>
      </label>
      <div className="col-auto align-self-end"><button className="btn btn-primary">Apply</button></div>
    </form>
    {feed === undefined ? <p role="status">Reading stored checks…</p> : !Array.isArray(feed?.data) || !feed.data.every(validFinding)
      ? <p role="alert">Findings unavailable. Refresh to retry.</p> : <>
        <p role="status">{feed.total} findings · Evaluated {feed.evaluated_at} UTC</p>
        {!feed.total && <p className="tile">{feed.sufficient ? 'No matching rule triggered.' : 'Insufficient fresh, contiguous evidence for these filters.'}</p>}
        {feed.data.map(row => <Finding row={row} key={row.rule + row.ids.join('-')}/>)}
        {(page > 1 || feed.last_page > 1) && <div className="d-flex align-items-center gap-2 flex-wrap">
          <button className="btn btn-outline-primary" disabled={page === 1} onClick={() => setPage(Math.min(page - 1, feed.last_page))}>Previous</button>
          <span>{page > feed.last_page ? 'Page expired' : page + ' / ' + feed.last_page}</span>
          <button className="btn btn-outline-primary" disabled={page >= feed.last_page} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
  </>
}
