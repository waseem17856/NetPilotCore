export const sources = { local: 'Measured TCP 443', simulated: 'Simulated' }
export const states = {
  alerts: ['active', 'acknowledged', 'resolved'],
  incidents: ['open', 'in_progress', 'resolved', 'closed'],
  maintenance: ['scheduled', 'in_progress', 'awaiting_verification', 'verified', 'cancelled'],
}

export function totals(rows, source) {
  let successful = 0
  let failed = 0
  for (const row of rows) {
    if (row.source === source) {
      successful += row.successful
      failed += row.failed
    }
  }
  const total = successful + failed
  return { successful, failed, total, percent: total ? +(100 * successful / total).toFixed(2) : null }
}

export function validRange(from, to) {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000
  return days >= 0 && days < 92
}

// Export only aggregate fields. Device names and free-text records never enter the file.
export function reportCsv(data) {
  const rows = [['From UTC','To UTC','Device ID','Work scope','Section','Source','Day UTC','Metric','Value']]
  function add(section, source, day, metric, value) {
    rows.push([data.from, data.to, data.device_id ?? 'All active', data.assigned_only ? 'Assigned' : 'All',
      section, source, day, metric, value ?? ''])
  }
  add('Inventory', '', '', 'Current active devices in scope', data.device_id ? 1 : data.devices.length)
  for (const source of Object.keys(sources)) {
    const summary = totals(data.checks, source)
    for (const field of ['successful','failed','percent']) add('Checks', sources[source], '', field, summary[field])
    for (const state of states.alerts) add('Alerts', sources[source], '', state, data.alerts[source][state] ?? 0)
  }
  for (const row of data.checks) {
    for (const field of ['successful','failed','percent','latency_ms']) {
      add('Daily checks', sources[row.source], row.day, field, row[field])
    }
  }
  for (const section of ['incidents','maintenance']) {
    for (const state of states[section]) add(section, '', '', state, data[section][state] ?? 0)
  }
  return rows.map(row => row.join(',')).join('\r\n') + '\r\n'
}
