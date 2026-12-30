import { useId, useState } from 'react'
import CurrencySearch from './CurrencySearch'
import NumberInput from './NumberInput'
import RatePicker from './RatePicker'
import { useRates } from '../api/rates'
import { formatMoney } from '../utils/money'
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

  // Picking the currency already on the other side swaps the two
  const menu = (label, value, onChange) => (
    <CurrencySearch id={`${id}-${label.toLowerCase()}`} label={label} value={value} onChange={onChange} />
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
