export function checkLabel(row) {
  if (row.source === 'simulated') return 'Simulated check'
  if (row.source === 'local') return 'Measured TCP 443 · ' + row.address
  return 'Unknown source'
}

export function alertQuery(filters) {
  return new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString()
}
