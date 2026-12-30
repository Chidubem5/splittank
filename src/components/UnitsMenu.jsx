import { useId } from 'react'
import CurrencySearch from './CurrencySearch'
import { currencySymbol } from '../utils/money'
import { UNITS } from '../utils/units'

// Header menu. `currency` is what fuel and tolls are paid in, and `totals` is
// what the results show in.
export default function UnitsMenu({ currency, totals, units, onCurrency, onTotals, onUnits }) {
  const id     = useId()
  const symbol = currencySymbol(currency)
  const money  = currency !== totals ? `${currency} → ${totals}` : symbol === currency ? currency : `${symbol} ${currency}`
  const menu = (name, label, value, onChange) => (
    <div className="field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <CurrencySearch id={`${id}-${name}`} value={value} onChange={onChange} />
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
