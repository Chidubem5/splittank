import { useId } from 'react'

// In a custom split everyone owes a different amount, and there are no
// accounts, so the viewer says which passenger they are. Starts unpicked so
// nobody pays passenger 1's share by default. `amounts` are ready to show.
export default function PassengerPicker({ amounts, value, onChange }) {
  const id = useId()
  return (
    <div className="field viewer-share-picker">
      <label htmlFor={id}>Which passenger are you?</label>
      <select id={id} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Choose…</option>
        {amounts.map((amount, i) => (
          <option key={i} value={i}>Passenger {i + 1} — {amount}</option>
        ))}
      </select>
    </div>
  )
}
