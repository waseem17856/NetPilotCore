export const labels = {
  scheduled: 'Scheduled', in_progress: 'In progress', awaiting_verification: 'Awaiting verification',
  verified: 'Verified', cancelled: 'Cancelled', upcoming: 'Next 7 days', overdue: 'Overdue',
  create: 'Schedule work', edit: 'Edit plan', assign: 'Assign technician', start: 'Start work',
  comment: 'Add comment', complete: 'Submit result', verify: 'Verify', return: 'Return for work', cancel: 'Cancel work',
}

export function utc(value) {
  return value.length === 16 ? value + ':00Z' : value + 'Z'
}

export function fields(entries) {
  const result = Object.fromEntries(entries)
  for (const name of ['device_id', 'incident_id', 'assignee_id']) {
    if (name in result) result[name] = Number(result[name]) || null
  }
  for (const name of ['planned_start', 'planned_end']) {
    if (result[name]) result[name] = utc(result[name])
  }
  return result
}

export function filters(entries) {
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (value) params.set(key, ['from', 'to'].includes(key) ? utc(value) : value)
  }
  return params
}
