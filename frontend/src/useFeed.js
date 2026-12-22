import { useEffect, useState } from 'react'
import { api } from './api'

const responseData = response => response.data

export default function useFeed(url, read = responseData) {
  const [result, setResult] = useState()
  useEffect(() => {
    if (!url) return
    let controller
    function load() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      api.get(url, { signal }).then(response => {
        if (!signal.aborted) setResult({ url, data: read(response) })
      }).catch(() => {
        if (!signal.aborted) setResult({ url, data: null })
      })
    }
    load()
    const timer = setInterval(load, 60000)
    window.addEventListener('feed-change', load)
    return () => {
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('feed-change', load)
    }
  }, [url, read])
  return result?.url === url ? result.data : undefined
}
