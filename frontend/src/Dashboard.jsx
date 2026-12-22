import useFeed from './useFeed'
import { checkLabel } from './alertData'
import { overview, breakdown, stateLabels } from './monitoringData'
import { useEffect, useState } from 'react'
import { api } from './api'
import { Link } from "react-router-dom"
import { backendOnline, deviceMetrics } from './dashboardData'

function BackendStatus() {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState('Checking')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api.get('/api/health', { signal })
      .then(({ data }) => {
        if (!signal.aborted) setStatus(backendOnline(data) ? 'Online' : 'Unavailable')
      })
      .catch(() => { if (!signal.aborted) setStatus('Unavailable') })
    return () => controller.abort()
  }, [attempt])

  return <div className="d-flex align-items-center gap-2">
    <span role="status" className={'service ' + status}>Backend {status.toLowerCase()}</span>
    <button className="btn bg-white border" disabled={status === 'Checking'}
      aria-label="Refresh backend status" title="Refresh backend status" onClick={() => {
        setStatus('Checking')
        setAttempt(attempt + 1)
      }}><i className="bi-arrow-clockwise" aria-hidden="true"/></button>
  </div>
}

function Metric({ label, icon, tone, count = null, detail }) {
  return <div className="col">
    <div className="tile h-100">
      <i aria-hidden="true" className={'symbol bi-' + icon + ' ' + tone}/>
      <h2>{label}</h2>
      <div className="fs-3 fw-semibold">{count ?? '—'}</div>
      <small>{count === '…' ? 'Loading…' : count === null ? 'Unavailable' : detail ?? 'In inventory'}</small>
    </div>
  </div>
}

export default function Dashboard({ role }) {
  const admin = role === 'Administrator'
  const activity = useFeed(admin ? '/api/admin/activity' : null)
  const feed = useFeed('/api/alerts')
  const maintenance = useFeed("/api/maintenance/stats")
  const stats = useFeed('/api/incidents/stats')
  const summary = useFeed('/api/monitoring', overview)
  return <>
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
      <h1 className="fs-2 fw-bold mb-0">Network overview</h1>
      <Link className="btn btn-outline-primary ms-auto" to="/reports">Reports and analytics →</Link>
      <BackendStatus/>
    </div>
    {summary === null && <p role="alert">Monitoring unavailable. Reload to retry.</p>}
    <p>Each device contributes its latest check state. A failed TCP 443 connection does not establish a device outage.</p>
    {summary?.simulated && <p className="alert alert-info">Device counts include simulated checks.</p>}
    <div className="row row-cols-2 row-cols-xl-3 g-3">
      <Metric label="Total devices" icon="hdd-stack" tone="blue" count={summary === undefined ? '…' : summary?.total}/>
      {deviceMetrics(summary).map(({state, count}, i) =>
        <Metric key={state} label={stateLabels[state]} detail={breakdown(summary, state)}
          icon={['check-circle','dash-circle','question-circle','clock'][i]}
          tone={['green','red','blue','amber'][i]} count={count}/> )}
      <Metric label="Active alerts" icon="bell" tone="amber" count={feed === undefined ? "…" : feed?.active} detail={feed?.simulated_active + " simulated"}/>
    </div>
    <section className="tile mt-3">
      <h2><Link to="/incidents">Incidents →</Link></h2>
      {stats === undefined && <p role="status">Loading incident totals…</p>}
      {stats === null && <p role="alert">Incident totals unavailable.</p>}
      <div className="d-flex flex-wrap gap-3">{["open","in_progress","resolved","closed"].map(state =>
        <Link className="text-capitalize text-body text-decoration-none" key={state} to={"/incidents?state=" + state}><strong>{stats?.[state] ?? "—"}</strong> {state.replace("_", " ")}</Link>)}</div>
    </section>
    <section className="tile mt-3">
      <h2><Link to="/maintenance">Maintenance →</Link></h2>
      {maintenance === undefined && <p role="status">Loading maintenance totals…</p>}
      {maintenance === null && <p role="alert">Maintenance totals unavailable.</p>}
      <div className="d-flex flex-wrap gap-3">{Object.entries({
        upcoming: 'Next 7 days', in_progress: 'In progress', overdue: 'Overdue', awaiting_verification: 'Awaiting verification',
      }).map(([key, label]) => <Link className="text-body text-decoration-none" key={key} to={'/maintenance?bucket=' + key}>
        <strong>{maintenance?.[key] ?? '—'}</strong> {label}</Link>)}</div>
    </section>
    <div className="row g-3 mt-1">
      <div className="col-12">
        <Link className="btn btn-outline-secondary" to="/monitoring">View monitoring history →</Link>
      </div>
      <div className={admin ? "col-md-6" : "col-12"}>
        <section className="tile h-100"><h2>Recent alerts</h2>
          {feed?.alerts.data.slice(0, 3).map(row => <p key={row.id} className="text-break"><strong>{row.name}</strong> · {checkLabel(row)}<br/>{row.severity} · {row.state}</p>)}
          {feed?.alerts.total === 0 && <p>No alerts yet.</p>}
          {feed === null && <p>Alerts unavailable.</p>}
          <Link to="/alerts">View alerts →</Link>
        </section>
      </div>
      {admin && <div className="col-md-6">
        <section className="tile h-100">
          <h2>Recent activity</h2>
          {activity?.items.slice(0,3).map(item => <p key={item.id}>
            <strong>{item.area} · {item.action}</strong> · HTTP {item.status}<br/><small>{item.created_at} UTC</small>
          </p>)}
          {activity?.total === 0 && <p>No events yet.</p>}
          {activity === null && <p role="alert">Activity unavailable.</p>}
          <Link to="/activity">View activity log →</Link>
        </section>
      </div>}
    </div>
  </>
}
