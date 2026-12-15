import { useId, useState } from 'react'

// Menu that reads out one state's price. The map itself is mouse and touch
// only, and the smallest states are hard to hit on a phone.
export default function StateLookup({ prices, format, initialState }) {
  const [picked, setPicked] = useState(null)
  const id    = useId()
  const state = picked ?? initialState ?? ''
  return (
    <div className="state-lookup">
      <label htmlFor={id}>Look up a state</label>
      <select id={id} value={state} onChange={e => setPicked(e.target.value)}>
        <option value="">Select a state…</option>
        {Object.keys(prices).sort().map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <output htmlFor={id}>{prices[state] != null ? format(prices[state]) : ''}</output>
    </div>
  )
}
