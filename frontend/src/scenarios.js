export const scenarios = {
  normal: ['Normal connectivity', 'Five passes'],
  repeated: ['Repeated failures', 'Five failures'],
  intermittent: ['Intermittent connectivity', 'Pass, fail, pass, fail, pass'],
  correlation: ['Connected-device fault correlation', 'Five failures on each device'],
  recovery: ['Recovery', 'Two failures followed by three passes'],
}

export function simulatedNeighbors(data, id) {
  if (!Array.isArray(data?.connections) || !Array.isArray(data.devices)) return []
  const ids = new Set()
  for (const { device_a, device_b } of data.connections) {
    if (device_a === id) ids.add(device_b)
    if (device_b === id) ids.add(device_a)
  }
  return data.devices.filter(d => d.source === 'simulated' && d.id !== id && ids.has(d.id))
}
