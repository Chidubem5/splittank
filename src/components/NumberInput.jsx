// Number field with the decimal keypad on phones. Browsers change a focused
// number input when you scroll over it, so it gives up focus on scroll.
export default function NumberInput(props) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      autoComplete="off"
      {...props}
      onWheel={e => e.currentTarget.blur()}
    />
  )
}
