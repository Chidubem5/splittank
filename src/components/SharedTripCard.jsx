import PaymentButtons from './PaymentButtons'
import PassengerPicker from './PassengerPicker'

// What a passenger sees first when they open a shared link: what they owe and
// how to pay it. `amount` is null until a custom-split passenger is picked.
export default function SharedTripCard({ result, amount, passenger, onPassengerChange, venmo, cashApp }) {
  return (
    <section className="shared-trip" aria-labelledby="shared-trip-title">
      <h2 id="shared-trip-title" className="shared-trip-title">
        {amount === null ? 'Find your share' : <>You owe <strong>${amount.toFixed(2)}</strong></>}
      </h2>
      <p className="shared-trip-note">
        Your share of a {Math.round(result.miles)}-mile{result.roundTrip ? ' round' : ''} trip that cost ${result.totalCost.toFixed(2)}.
      </p>
      {result.customAmounts?.length > 1 && (
        <PassengerPicker amounts={result.customAmounts} value={passenger} onChange={onPassengerChange} />
      )}
      {amount !== null && (venmo || cashApp
        ? <PaymentButtons amount={amount.toFixed(2)} venmoHandle={venmo} cashAppHandle={cashApp} />
        : <p className="shared-trip-note">Ask the driver how they’d like to be paid.</p>
      )}
      <p className="shared-trip-links">
        <a href="#trip">See the math</a>
        <a href="/">Start your own trip</a>
      </p>
    </section>
  )
}
