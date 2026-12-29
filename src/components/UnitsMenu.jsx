import { useId } from 'react'
import { CURRENCY_CODES } from '../data/countries'
import { currencyName, currencySymbol } from '../utils/money'
import { UNITS } from '../utils/units'

// Built once: the calculator redraws on every keystroke
const CURRENCIES = CURRENCY_CODES.map(code => ({ code, name: currencyName(code) }))

// Header menu for changing the currency and units the country set.
export default function UnitsMenu({ currency, units, onCurrency, onUnits }) {
  const id     = useId()
  const symbol = currencySymbol(currency)
  return (
    <details className="units-menu">
      <summary>
        <span className="sr-only">Currency and units: </span>
        {symbol !== currency && `${symbol} `}{currency} · {UNITS[units].distanceName}
      </summary>
      <div className="units-menu-panel">
        <div className="field">
          <label htmlFor={`${id}-currency`}>Currency</label>
          <select id={`${id}-currency`} value={currency} onChange={e => onCurrency(e.target.value)}>
            {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </select>
          <p className="county-note">Amounts aren’t converted yet, so type prices in the currency you pick.</p>
        </div>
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
