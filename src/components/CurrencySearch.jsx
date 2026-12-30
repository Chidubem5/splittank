import { useState } from 'react'
import Combobox from './Combobox'
import { CURRENCY_CODES } from '../data/countries'
import { currencyName } from '../utils/money'
import { searchCurrencies } from '../utils/currencySearch'

// Built once: the calculator redraws on every keystroke
const LABELS  = Object.fromEntries(CURRENCY_CODES.map(code => [code, `${code} · ${currencyName(code)}`]))
const OPTIONS = Object.values(LABELS)
const CODE_OF = Object.fromEntries(CURRENCY_CODES.map(code => [LABELS[code], code]))
const search  = text => searchCurrencies(text).map(code => LABELS[code]).filter(Boolean)

// A currency box you can search by code, currency name or country ("ngn",
// "naira", "Nigeria", "UK"). The list shows only the code and currency name.
// Typing only filters the list. The currency changes when an option is picked,
// because changing the one prices are typed in empties the price boxes. Leaving
// the box half typed puts the current currency back. `label` names the box for
// screen readers when no visible <label> points at `id`.
export default function CurrencySearch({ id, value, onChange, label }) {
  const [text, setText] = useState(null)   // null = show the current currency
  return (
    <div className="currency-search" onBlur={() => setText(null)}>
      <Combobox
        id={id}
        label={label}
        options={OPTIONS}
        search={search}
        value={text ?? LABELS[value] ?? value}
        onChange={next => {
          if (CODE_OF[next]) { setText(null); if (CODE_OF[next] !== value) onChange(CODE_OF[next]) }
          else setText(next)
        }}
        placeholder="Search currency or country"
      />
    </div>
  )
}
