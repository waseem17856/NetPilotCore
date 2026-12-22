import { useState } from 'react'
import useFeed from './useFeed'
import { reportCsv, sources, states, totals, validRange } from './reportData'

function download(data) {
  const url = URL.createObjectURL(new Blob([reportCsv(data)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'netpilot-' + data.from + '-' + data.to + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Filters({ data, apply }) {
  const [error, setError] = useState('')
  function submit(event) {
    event.preventDefault()
    const params = new URLSearchParams(new FormData(event.currentTarget))
    if (!validRange(params.get('from'), params.get('to'))) return setError('Choose 1–92 consecutive days.')
    if (!params.get('device_id')) params.delete('device_id')
    setError('')
    apply(params.toString())
    window.dispatchEvent(new Event('feed-change'))
  }
  return <form className="tile mb-3" onSubmit={submit}>
    <div className="row g-2 align-items-end">
      {['from','to'].map(key => <label className="col-sm-6 col-lg-3" key={key}>{key === 'from' ? 'From' : 'Through'} (UTC)
        <input className="form-control" type="date" name={key} min="1000-01-01" max="9998-12-31" required defaultValue={data[key]}/>
      </label>)}
      <label className="col-sm-8 col-lg-4">Device
        <select className="form-select" name="device_id" defaultValue={data.device_id ?? ''}>
          <option value="">All active devices</option>
          {data.devices.map(device => <option key={device.id} value={device.id}>{device.name} #{device.id}</option>)}
        </select>
      </label>
      <div className="col-sm-4 col-lg-2"><button className="btn btn-primary w-100">Apply</button></div>
    </div>
    {error && <p role="alert" className="text-danger mt-2 mb-0">{error}</p>}
  </form>
}

function Breakdown({ title, counts, keys }) {
  const total = keys.reduce((sum, key) => sum + (counts[key] ?? 0), 0)
  return <div className="col"><section className="tile h-100">
    <h2>{title} · {total}</h2>
    {keys.map(key => <div key={key} className="mt-2">
      <div className="d-flex justify-content-between gap-2"><span className="text-capitalize">{key.replaceAll('_', ' ')}</span><strong>{counts[key] ?? 0}</strong></div>
      <div aria-hidden="true" className="progress" style={{height:6}}>
        <div className="progress-bar bg-success" style={{width: (total ? 100 * (counts[key] ?? 0) / total : 0) + '%'}}/>
      </div>
    </div>)}
  </section></div>
}

function MonitoringResults({ checks }) {
  return <section className="tile my-3">
    <h2>Monitoring checks</h2>
    <p>Success rates use retained checks only. Missing days have no samples. A failed connection alone cannot establish an outage.</p>
    <div className="row g-2">
      {Object.entries(sources).map(([source, label]) => {
        const result = totals(checks, source)
        return <div className="col-md-6" key={source}>
          <div className="bg-body-tertiary p-3 rounded-3">
            <h3 className="fs-6">{label}</h3>
            <strong className="fs-4">{result.percent === null ? 'No samples' : result.percent + '% successful'}</strong>
            <div>{result.successful} successful · {result.failed} failed</div>
          </div>
        </div>
      })}
    </div>
    {checks.length > 0 && <details className="mt-3">
      <summary>Daily results by source</summary>
      <div className="table-responsive" tabIndex={0} role="region" aria-label="Daily checks">
        <table className="table table-sm align-middle">
          <caption>Mean latency uses successful checks with recorded latency. A dash means unavailable.</caption>
          <thead><tr>{['Day (UTC)','Source','Successful','Failed','Success rate','Mean latency'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{checks.map(row => <tr key={row.day + row.source}>
            <th scope="row">{row.day}</th><td>{sources[row.source]}</td><td>{row.successful}</td><td>{row.failed}</td>
            <td>{row.percent}%</td><td>{row.latency_ms === null ? '—' : row.latency_ms + ' ms'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </section>
}

export default function Reports() {
  const [query, setQuery] = useState('')
  const data = useFeed('/api/reports' + (query ? '?' + query : ''))
  if (data === undefined) return <p role="status">Loading reports…</p>
  if (!data) return <section className="tile" role="alert">Report unavailable. Check your session and device access.
    <button className="btn btn-outline-primary ms-2" onClick={() => window.location.reload()}>Reload defaults</button></section>
  const device = data.devices.find(item => item.id === data.device_id)
  return <>
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h1 className="fs-2 fw-bold mb-0">Reports and analytics</h1>
      <button className="btn btn-outline-primary" onClick={() => download(data)}><i className="bi-download me-2" aria-hidden="true"/>Download CSV</button>
    </div>
    <Filters key={query} data={data} apply={setQuery}/>
    <div className="text-break" role="status">
      <strong>{data.from} – {data.to} UTC</strong> · {device ? device.name + ' #' + device.id : data.devices.length + ' active devices'}
      <small className="d-block">Generated {data.generated_at} · Archived devices excluded</small>
    </div>
    <MonitoringResults checks={data.checks}/>
    <h2 className="fs-5">Alerts created in the period</h2>
    <div className="row row-cols-1 row-cols-md-2 g-3">
      {Object.entries(sources).map(([key, title]) => <Breakdown key={key} title={title} counts={data.alerts[key]} keys={states.alerts}/>)}
    </div>
    <h2 className="fs-5 mt-4">{data.assigned_only ? 'Work currently assigned to you' : 'All work in scope'}</h2>
    <p>Counts reflect current states. Incidents use creation dates and maintenance uses planned start dates.
      {!device && ' The all-device view includes incidents without a device.'}</p>
    <div className="row row-cols-1 row-cols-md-2 g-3">
      <Breakdown title="Incidents" keys={states.incidents} counts={data.incidents}/>
      <Breakdown title="Maintenance" keys={states.maintenance} counts={data.maintenance}/>
    </div>
  </>
}
