import { useId, useState } from 'react'
import Combobox from './Combobox'
import { CURRENCY_CODES } from '../data/countries'
import { searchCurrencies } from '../utils/currencySearch'
import { currencyName, currencySymbol } from '../utils/money'
import { UNITS } from '../utils/units'

// Built once: the calculator redraws on every keystroke
const LABELS = Object.fromEntries(CURRENCY_CODES.map(code => [code, `${code} · ${currencyName(code)}`]))
const OPTIONS = Object.values(LABELS)
const CODE_OF = Object.fromEntries(CURRENCY_CODES.map(code => [LABELS[code], code]))
const search  = text => searchCurrencies(text).map(code => LABELS[code]).filter(Boolean)

// A currency box you can search by code, currency name or country ("ngn",
// "naira", "Nigeria", "UK"). The list shows only the code and currency name.
// Typing only filters the list. The currency changes when an option is picked,
// because changing the one prices are typed in empties the price boxes. Leaving
// the box half typed puts the current currency back.
function CurrencySearch({ id, value, onChange }) {
  const [text, setText] = useState(null)   // null = show the current currency
  return (
    <div onBlur={() => setText(null)}>
      <Combobox
        id={id}
        options={OPTIONS}
        value={text ?? LABELS[value] ?? value}
        onChange={next => {
          if (CODE_OF[next]) { setText(null); if (CODE_OF[next] !== value) onChange(CODE_OF[next]) }
          else setText(next)
        }}
        search={search}
        placeholder="Search currency or country"
      />
    </div>
  )
}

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
