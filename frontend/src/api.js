import axios from 'axios'

export const api = axios.create({
  headers: { Accept: 'application/json' },
  timeout: 15000,
  withCredentials: true,
  withXSRFToken: true,
})

// Axios snapshots interceptors when a request starts. Ignore late responses
// from a previous session even after a different user signs in.
export function watchSession(onExpired) {
  let active = true
  const id = api.interceptors.response.use(undefined, error => {
    if (active && error.response?.status === 401) {
      active = false
      onExpired()
    }
    return Promise.reject(error)
  })
  return () => {
    active = false
    api.interceptors.response.eject(id)
  }
}
