// Reject unexpected evidence instead of rendering an unknown outcome as a pass.
export function validFinding(row) {
  const pair = row?.rule === 'neighbor'
  if (!pair && !['repeated', 'intermittent'].includes(row?.rule)) return false
  if (!Array.isArray(row.devices) || row.devices.length !== (pair ? 2 : 1)) return false
  if (pair && (!Number.isInteger(row.connection) || !Number.isInteger(row.seconds) ||
    row.seconds < 0 || row.seconds > 300 || row.devices[0]?.id === row.devices[1]?.id)) return false
  return row.devices.every((device, index) => {
    if (!device || device.id !== row.ids?.[index] || !Number.isInteger(device.id) ||
      device.source !== row.devices[0].source || !Array.isArray(device.manual) || !Array.isArray(device.linked)) return false
    if (device.source !== 'simulated' && !(device.source === 'local' && typeof device.address === 'string' && device.address)) return false
    const samples = device.samples
    if (!Array.isArray(samples) || samples.length < 2 || samples.length > 5 ||
      !samples.every(s => ['online', 'offline'].includes(s?.status) && typeof s.checked_at === 'string')) return false
    if (row.rule !== 'intermittent') return samples.slice(0, 2).every(s => s.status === 'offline')
    const changes = samples.filter((s, i) => i && s.status !== samples[i - 1].status).length
    return samples.length === 5 && changes >= 3 && changes === device.transitions
  })
}
