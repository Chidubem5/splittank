import PaymentButtons from './PaymentButtons'
import PassengerPicker from './PassengerPicker'
import { formatMoney } from '../utils/money'
import { fromUS, tripLength } from '../utils/units'

// What a passenger sees first when they open a shared link: what they owe and
// how to pay it. `amount` is null until a custom-split passenger is picked.
export default function SharedTripCard({ result, amount, currency, units, passenger, onPassengerChange, venmo, cashApp }) {
  const length = tripLength(Math.round(fromUS('distance', result.miles, units)), units)
  return (
    <section className="shared-trip" aria-labelledby="shared-trip-title">
      <h2 id="shared-trip-title" className="shared-trip-title">
        {amount === null ? 'Find your share' : <>You owe <strong>{formatMoney(amount, currency)}</strong></>}
      </h2>
      <p className="shared-trip-note">
        Your share of a {length}{result.roundTrip ? ' round' : ''} trip that cost {formatMoney(result.totalCost, currency)}.
      </p>
      {result.customAmounts?.length > 1 && (
        <PassengerPicker amounts={result.customAmounts} currency={currency} value={passenger} onChange={onPassengerChange} />
      )}
      {amount !== null && (currency === 'USD' && (venmo || cashApp)
        ? <PaymentButtons amount={amount} venmoHandle={venmo} cashAppHandle={cashApp} />
        : <p className="shared-trip-note">Ask the driver how they’d like to be paid.</p>
      )}
      <p className="shared-trip-links">
        <a href="#trip">See the math</a>
        <a href="/">Start your own trip</a>
      </p>
    </section>
  )
}
