import { useId } from 'react'
import { CURRENCY_CODES } from '../data/countries'
import { currencyName, currencySymbol } from '../utils/money'
import { UNITS } from '../utils/units'

// Built once: the calculator redraws on every keystroke
const CURRENCIES = CURRENCY_CODES.map(code => ({ code, name: currencyName(code) }))

// Header menu. `currency` is what fuel and tolls are paid in, and `totals` is
// what the results show in.
export default function UnitsMenu({ currency, totals, units, onCurrency, onTotals, onUnits }) {
  const id     = useId()
  const symbol = currencySymbol(currency)
  const money  = currency !== totals ? `${currency} → ${totals}` : symbol === currency ? currency : `${symbol} ${currency}`
  const menu = (name, label, value, onChange) => (
    <div className="field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <select id={`${id}-${name}`} value={value} onChange={e => onChange(e.target.value)}>
        {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
      </select>
    </div>
  )
  return (
    <details className="units-menu">
      <summary>
        <span className="sr-only">Currency and units: </span>
        {money} · {UNITS[units].distanceName}
      </summary>
      <div className="units-menu-panel">
        {menu('totals', 'Show totals in', totals, onTotals)}
        {menu('currency', 'Prices you type are in', currency, onCurrency)}
        <div className="field">
          <label htmlFor={`${id}-units`}>Units</label>
          <select id={`${id}-units`} value={units} onChange={e => onUnits(e.target.value)}>
            {Object.entries(UNITS).map(([key, { name }]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
      </div>
    </details>
  )
}
