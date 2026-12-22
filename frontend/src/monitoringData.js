export const stateLabels = {
  online: 'Successful checks', offline: 'Failed checks', unknown: 'Unknown', stale: 'Stale',
}
const sources = ['local', 'simulated']
const positive = n => Number.isSafeInteger(n) && n > 0
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value))
const latency = value => Number.isSafeInteger(value) && value >= 0

export function statusLabel(state, source) {
  if (!Object.hasOwn(stateLabels, state) || (!sources.includes(source) && !(state === 'unknown' && source === null))) return null
  if (state === 'unknown' || state === 'stale') return stateLabels[state]
  return state === 'online' ? 'Succeeded' : 'Failed'
}

function validDevice(d) {
  if (!positive(d?.id) || typeof d.name !== 'string' || typeof d.local_allowed !== 'boolean') return false
  const state = d.monitoring_status
  if (typeof state !== 'string' || !statusLabel(state, d.source)) return false
  if (d.source === null ? d.interval_minutes !== null : !positive(d.interval_minutes) || d.interval_minutes > 60) return false
  if (state === 'unknown') return d.checked_at === null && d.latency_ms === null && d.samples === 0 && d.availability === null
  if (!timestamp(d.checked_at)) return false
  if (d.latency_ms === null ? state === 'online' : state === 'offline' || !latency(d.latency_ms)) return false
  if (d.samples === 0) return state === 'stale' && d.availability === null
  return positive(d.samples) && Number.isFinite(d.availability) && d.availability >= 0 && d.availability <= 100
}

export function overview(response) {
  const d = response?.data
  if (response?.status !== 200 || !Array.isArray(d?.devices) || typeof d.can_manage !== 'boolean' ||
      d.total !== d.devices.length || !d.devices.every(validDevice) || new Set(d.devices.map(row => row.id)).size !== d.total) return null
  if (d.simulated !== d.devices.some(row => row.source === 'simulated' && row.checked_at !== null)) return null
  for (const state of Object.keys(stateLabels)) {
    if (d.counts?.[state] !== d.devices.filter(row => row.monitoring_status === state).length) return null
  }
  return d
}

export function historyData(response, id) {
  const d = response?.data
  if (response?.status !== 200) return null
  for (const key of ['checks', 'changes']) {
    const rows = d?.[key]
    if (!Array.isArray(rows) || rows.length > 50 || !rows.every(row =>
      positive(row?.id) && row.device_id === id && timestamp(row.checked_at) &&
      sources.includes(row.source) && (row.source === 'simulated' ? row.address === '' : typeof row.address === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(row.address)) &&
      ['online', 'offline'].includes(row.status) &&
      (key === 'changes' || (row.status === 'online' ? latency(row.latency_ms) : row.latency_ms === null))
    )) return null
  }
  return d
}

export function writeSucceeded(response, configuring) {
  return configuring ? response?.status === 204 : response?.status === 200 && response.data?.result === 'recorded'
}

export function breakdown(summary, state) {
  if (!summary) return ''
  const rows = summary.devices.filter(d => d.monitoring_status === state)
  const simulated = rows.filter(d => d.source === 'simulated').length
  const local = rows.filter(d => d.source === 'local').length
  return [simulated && simulated + ' simulated', local && local + ' TCP 443',
    rows.length > simulated + local && (rows.length - simulated - local) + ' disabled'].filter(Boolean).join(' · ')
}
