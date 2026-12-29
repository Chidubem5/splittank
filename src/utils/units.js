// units.js — distance, fuel and fuel economy in the units people use locally.
//
// The calculator works in US units (miles, US gallons, mpg), because the car
// data, state prices and toll rates all come that way. These helpers convert
// what someone types on the way in and what they see on the way out. For US
// units every conversion returns the number untouched.

import { positive } from './number.js'

const KM_PER_MILE    = 1.609344
const L_PER_GALLON   = 3.785411784                       // US gallon
const UK_PER_US_MPG  = 4.54609 / L_PER_GALLON            // a UK gallon is 20% larger
const L_PER_100KM    = 100 * L_PER_GALLON / KM_PER_MILE  // 235.2; L/100 km = this ÷ mpg
const KWH_PER_100KM  = 100 / KM_PER_MILE                 // 62.1; kWh/100 km = this ÷ (mi/kWh)

const SAME  = { toUS: n => n, fromUS: n => n }
const times = k => ({ toUS: n => n / k, fromUS: n => n * k })
const per   = k => ({ toUS: n => k / n, fromUS: n => k / n })   // "used per distance" units run backwards

const KM        = times(KM_PER_MILE)
const LITRES    = times(L_PER_GALLON)
const PER_LITRE = times(1 / L_PER_GALLON)

// name is the menu text. The other names go after a number.
export const UNITS = {
  us: {
    name: 'Miles, US gallons, mpg',
    distanceName: 'miles', distanceShort: 'mi', volumeName: 'gal', economyName: 'mpg', evName: 'mi/kWh', evTypical: '3–5',
    distance: SAME, volume: SAME, price: SAME, economy: SAME, ev: SAME,
  },
  uk: {
    name: 'Miles, litres, UK mpg',
    distanceName: 'miles', distanceShort: 'mi', volumeName: 'L', economyName: 'UK mpg', evName: 'mi/kWh', evTypical: '3–5',
    distance: SAME, volume: LITRES, price: PER_LITRE, economy: times(UK_PER_US_MPG), ev: SAME,
  },
  metric: {
    name: 'Kilometres, litres, L/100 km',
    distanceName: 'km', distanceShort: 'km', volumeName: 'L', economyName: 'L/100 km', evName: 'kWh/100 km', evTypical: '12–21',
    distance: KM, volume: LITRES, price: PER_LITRE, economy: per(L_PER_100KM), ev: per(KWH_PER_100KM),
  },
  kmpl: {
    name: 'Kilometres, litres, km/L',
    distanceName: 'km', distanceShort: 'km', volumeName: 'L', economyName: 'km/L', evName: 'km/kWh', evTypical: '5–8',
    distance: KM, volume: LITRES, price: PER_LITRE, economy: times(KM_PER_MILE / L_PER_GALLON), ev: KM,
  },
  kmgal: {
    name: 'Kilometres, US gallons, km/gal',
    distanceName: 'km', distanceShort: 'km', volumeName: 'gal', economyName: 'km/gal', evName: 'km/kWh', evTypical: '5–8',
    distance: KM, volume: SAME, price: SAME, economy: KM, ev: KM,
  },
}

// kind is 'distance', 'volume', 'price' (per gallon or litre), 'economy' or 'ev'.
export const toUS   = (kind, n, units) => (n == null ? null : UNITS[units][kind].toUS(n))
export const fromUS = (kind, n, units) => (n == null ? null : UNITS[units][kind].fromUS(n))

// A typed number is kept as { text, units }: exactly what was typed, and the
// units it was typed in. Switching units and back can then never change it.

// The entry as a number in US units, for the calculator. Null if blank or unusable.
export const entryInUS = (kind, entry) => (entry ? toUS(kind, positive(entry.text), entry.units) : null)

const DECIMALS = { distance: 1, volume: 1, price: 4, economy: 2, ev: 2 }

// The entry as text in `units`: 150 miles reads as 241.4 km.
export function entryText(kind, entry, units, decimals = DECIMALS[kind]) {
  if (!entry) return ''
  if (positive(entry.text) === null || UNITS[entry.units][kind] === UNITS[units][kind]) return entry.text
  return String(Number(fromUS(kind, entryInUS(kind, entry), units).toFixed(decimals)))
}

// "150-mile" or "240 km", to go before the word "trip".
export const tripLength = (distance, units) =>
  UNITS[units].distanceShort === 'km' ? `${distance} km` : `${distance}-mile`
