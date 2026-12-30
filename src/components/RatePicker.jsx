import { useId } from 'react'
import NumberInput from './NumberInput'
import { currencyName } from '../utils/money'
import { positive } from '../utils/number'
import { formatDay, formatMonth, formatRate, KIND_NAMES, pairRate, quoteOrder, rateDetails, rateKind, rateOptions } from '../utils/rates'

// Mansa and tradeNAIRA are free as long as this link shows wherever their rates do
const CREDITS = {
  mansa:      { text: 'Data by MansaAPI',     href: 'https://mansaapi.com' },
  tradeNaira: { text: 'Rate from tradeNAIRA', href: 'https://tradenaira.com' },
  dolarApi:   { text: 'Rate from DolarAPI',   href: 'https://dolarapi.com' },
  worldBank:  { text: 'World Bank estimate',  href: 'https://microdata.worldbank.org/catalog/6160' },
}

function note({ rates, status, options, kind, details, pair }) {
  if (kind === null) {
    if (status === 'failed' || !options.official) return 'Today’s rates aren’t available right now. Type the rate you got.'
    if (options.unknown) return `People often pay far more than the official rate for ${currencyName(options.unknown)}, and we have no street rate we trust. Type the rate you got, or use the official one.`
    return 'The street and official rates are far apart here. Which one did you get?'
  }
  if (kind === 'own') return null
  if (rates.savedOn) return `Live rates are down, so these were saved on ${formatDay(rates.savedOn)}.`
  if (details.differs) return `Our two sources disagree on this rate by ${Math.round(details.differs * 100)}%, so check it before you rely on it.`
  if (kind === 'street' && pair.includes('NGN')) return 'Paid with a foreign card? Banks charge close to the official rate, so switch to Official.'
  if (kind === 'official' && pair.includes('NGN') && !options.street) return 'There’s no fresh street rate for naira right now, so this is the official one.'
  return null
}

// Shows the rate between two currencies, where it came from, and lets people
// switch between the street and official ones or type what they got.
export default function RatePicker({ rates, status, from, to, choice, onChoice }) {
  const id = useId()
  if (status === 'loading') return <p className="county-note" role="status">Getting today’s rates…</p>

  const options = rateOptions(rates, from, to)
  const kind    = rateKind(options, choice)
  const [base, quote] = quoteOrder(rates, from, to)
  const rate    = pairRate(rates, base, quote, kind, positive(choice.own))
  const details = rateDetails(rates, from, to, kind)
  const message = note({ rates, status, options, kind, details, pair: [from, to] })
  const buttons = [
    options.street   && { value: 'street',   label: 'Street',   rate: pairRate(rates, base, quote, 'street') },
    options.official && { value: 'official', label: 'Official', rate: pairRate(rates, base, quote, 'official') },
    { value: 'own', label: 'My own rate' },
  ].filter(Boolean)

  return (
    <div className="rate-picker">
      {rate !== null && (
        <p className="rate-line">
          1 {base} = {formatRate(rate)} {quote}
          {kind !== 'own' && <span>
            {' '}· {KIND_NAMES[kind]}, {details.monthly ? formatMonth(details.date) : formatDay(details.date)}
            {details.sources.map(source => (
              <span key={source}> · <a href={CREDITS[source].href} target="_blank" rel="noopener noreferrer">{CREDITS[source].text}</a></span>
            ))}
          </span>}
        </p>
      )}
      {message && <p className="county-note">{message}</p>}
      <div className="rate-choices" role="group" aria-label={`Rate from ${from} to ${to}`}>
        {buttons.map(b => (
          <button key={b.value} type="button" aria-pressed={kind === b.value} onClick={() => onChoice({ ...choice, kind: b.value })}>
            {b.label}{b.rate ? <span>{formatRate(b.rate)}</span> : null}
          </button>
        ))}
      </div>
      {kind === 'own' && (
        <div className="field own-rate">
          <label htmlFor={`${id}-own`}>1 {base} =</label>
          <NumberInput id={`${id}-own`} value={choice.own} onChange={e => onChoice({ kind: 'own', own: e.target.value })} />
          <span>{quote}</span>
        </div>
      )}
      {(kind === 'official' || kind === 'street') && (
        <p className="county-note">For information only. Banks and cards usually charge a little more.</p>
      )}
    </div>
  )
}
