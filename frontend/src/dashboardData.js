export function adminLinks(role) {
  return role === 'Administrator' ? [['Users', 'people', '/users'], ['Activity log', 'journal-text', '/activity'], ['Settings', 'gear', '/settings']] : []
}

export function backendOnline(data) {
  return data?.application === 'NetPilot' && data.status === 'online'
}

export function deviceMetrics(summary) {
  return ['online', 'offline', 'unknown', 'stale'].map(state => ({
    state,
    count: summary === undefined ? '…' : summary?.counts?.[state] ?? null,
  }))
}
