// rates.js — loads today's exchange rates once per visit, the first time
// something on the page needs one. Trips paid and shown in dollars never do.

import { useEffect, useState } from 'react'

let request = null

function loadRates() {
  request ??= fetch('/api/rates')
    .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .catch(error => { request = null; throw error })   // try again next time
  return request
}

// With no rates the page still works: people can type their own.
const NO_RATES = { official: {}, street: {} }

// Returns { rates, status: 'idle' | 'loading' | 'ready' | 'failed' }.
export function useRates(needed) {
  const [state, setState] = useState({ rates: NO_RATES, status: 'loading' })
  useEffect(() => {
    if (!needed) return
    let cancelled = false
    loadRates().then(
      rates => { if (!cancelled) setState({ rates, status: 'ready' }) },
      ()    => { if (!cancelled) setState({ rates: NO_RATES, status: 'failed' }) })
    return () => { cancelled = true }
  }, [needed])
  return needed ? state : { rates: NO_RATES, status: 'idle' }
}
