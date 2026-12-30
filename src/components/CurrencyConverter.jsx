import { useId, useState } from 'react'
import NumberInput from './NumberInput'
import RatePicker from './RatePicker'
import { useRates } from '../api/rates'
import { CURRENCY_CODES } from '../data/countries'
import { currencyName, formatMoney } from '../utils/money'
import { positive } from '../utils/number'
import { NO_CHOICE, pairRate, rateKind, rateOptions } from '../utils/rates'

// Converts any amount between any two currencies. Starts with dollars and the
// visitor's own currency, or naira for visitors who already use dollars.
export default function CurrencyConverter({ home }) {
  const id = useId()
  const { rates, status } = useRates(true)
  const [amount, setAmount] = useState('100')
  const [[from, to], setPair] = useState(['USD', home === 'USD' ? 'NGN' : home])
  const [choice, setChoice] = useState(NO_CHOICE)
  const changePair = pair => { setPair(pair); setChoice(NO_CHOICE) }

  const kind = rateKind(rateOptions(rates, from, to), choice)
  const rate = pairRate(rates, from, to, kind, positive(choice.own))
  const n    = positive(amount)

  const menu = (label, value, onChange) => (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {CURRENCY_CODES.map(code => <option key={code} value={code}>{code} · {currencyName(code)}</option>)}
    </select>
  )

  return (
    <div className="converter">
      <div className="converter-row">
        <div className="field">
          <label htmlFor={`${id}-amount`}>Amount</label>
          <NumberInput id={`${id}-amount`} value={amount} onChange={e => setAmount(e.target.value)} />
        </div>
        {menu('From', from, code => changePair([code, code === to ? from : to]))}
        <button type="button" className="converter-swap" aria-label="Swap currencies" onClick={() => { setPair([to, from]) }}>⇅</button>
        {menu('To', to, code => changePair([code === from ? to : from, code]))}
      </div>
      <p className="converter-result" role="status">
        {n && rate ? <>{formatMoney(n, from)} = <strong>{formatMoney(n * rate, to)}</strong></> : n ? 'Pick a rate below.' : 'Type an amount.'}
      </p>
      <RatePicker rates={rates} status={status} from={from} to={to} choice={choice} onChoice={setChoice} />
    </div>
  )
}
