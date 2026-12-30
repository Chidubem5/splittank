import PaymentButtons from './PaymentButtons'
import PassengerPicker from './PassengerPicker'
import { formatMoney } from '../utils/money'

// What a passenger sees first when they open a shared link: what they owe and
// how to pay it. The amounts arrive as text in the driver's currency.
//
// amount:  null until a custom-split passenger is picked
// dollars: the same share as a number of US dollars for the payment apps, or null
// approx:  the share in the passenger's own currency, or null
export default function SharedTripCard({ length, total, amounts, amount, dollars, approx, rateLine, passenger, onPassengerChange, venmo, cashApp }) {
  const canPay = dollars !== null && (venmo || cashApp)
  return (
    <section className="shared-trip" aria-labelledby="shared-trip-title">
      <h2 id="shared-trip-title" className="shared-trip-title">
        {amount === null ? 'Find your share' : <>You owe <strong>{amount}</strong></>}
      </h2>
      {approx && <p className="shared-trip-note">About {approx}.</p>}
      <p className="shared-trip-note">
        Your share of a {length} trip that cost {total}.
      </p>
      {rateLine && <p className="shared-trip-note">{rateLine}</p>}
      {amounts?.length > 1 && (
        <PassengerPicker amounts={amounts} value={passenger} onChange={onPassengerChange} />
      )}
      {amount !== null && (canPay
        ? <>
            {formatMoney(dollars) !== amount && <p className="shared-trip-note">Venmo and Cash App send US dollars, so you’ll pay {formatMoney(dollars)}.</p>}
            <PaymentButtons amount={dollars} venmoHandle={venmo} cashAppHandle={cashApp} />
          </>
        : <p className="shared-trip-note">Ask the driver how they’d like to be paid.</p>
      )}
      <p className="shared-trip-links">
        <a href="#trip">See the math</a>
        <a href="/">Start your own trip</a>
      </p>
    </section>
  )
}
