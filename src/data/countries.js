// countries.js — the currency and units each country uses by default.
//
// Currencies come from Unicode CLDR 49 (the cldr-core package). Where a country
// has several, this is the one people are paid in. Anyone can pick another
// currency or other units on the page; these are only the starting point.

import { UNITS } from '../utils/units.js'

const CURRENCY = {
  AD: 'EUR', AE: 'AED', AF: 'AFN', AG: 'XCD', AI: 'XCD', AL: 'ALL', AM: 'AMD', AO: 'AOA',
  AR: 'ARS', AS: 'USD', AT: 'EUR', AU: 'AUD', AW: 'AWG', AX: 'EUR', AZ: 'AZN', BA: 'BAM',
  BB: 'BBD', BD: 'BDT', BE: 'EUR', BF: 'XOF', BG: 'EUR', BH: 'BHD', BI: 'BIF', BJ: 'XOF',
  BL: 'EUR', BM: 'BMD', BN: 'BND', BO: 'BOB', BQ: 'USD', BR: 'BRL', BS: 'BSD', BT: 'BTN',
  BW: 'BWP', BY: 'BYN', BZ: 'BZD', CA: 'CAD', CC: 'AUD', CD: 'CDF', CF: 'XAF', CG: 'XAF',
  CH: 'CHF', CI: 'XOF', CK: 'NZD', CL: 'CLP', CM: 'XAF', CN: 'CNY', CO: 'COP', CR: 'CRC',
  CU: 'CUP', CV: 'CVE', CW: 'XCG', CX: 'AUD', CY: 'EUR', CZ: 'CZK', DE: 'EUR', DJ: 'DJF',
  DK: 'DKK', DM: 'XCD', DO: 'DOP', DZ: 'DZD', EC: 'USD', EE: 'EUR', EG: 'EGP', EH: 'MAD',
  ER: 'ERN', ES: 'EUR', ET: 'ETB', FI: 'EUR', FJ: 'FJD', FK: 'FKP', FM: 'USD', FO: 'DKK',
  FR: 'EUR', GA: 'XAF', GB: 'GBP', GD: 'XCD', GE: 'GEL', GF: 'EUR', GG: 'GBP', GH: 'GHS',
  GI: 'GIP', GL: 'DKK', GM: 'GMD', GN: 'GNF', GP: 'EUR', GQ: 'XAF', GR: 'EUR', GT: 'GTQ',
  GU: 'USD', GW: 'XOF', GY: 'GYD', HK: 'HKD', HN: 'HNL', HR: 'EUR', HT: 'HTG', HU: 'HUF',
  ID: 'IDR', IE: 'EUR', IL: 'ILS', IM: 'GBP', IN: 'INR', IQ: 'IQD', IR: 'IRR', IS: 'ISK',
  IT: 'EUR', JE: 'GBP', JM: 'JMD', JO: 'JOD', JP: 'JPY', KE: 'KES', KG: 'KGS', KH: 'KHR',
  KI: 'AUD', KM: 'KMF', KN: 'XCD', KP: 'KPW', KR: 'KRW', KW: 'KWD', KY: 'KYD', KZ: 'KZT',
  LA: 'LAK', LB: 'LBP', LC: 'XCD', LI: 'CHF', LK: 'LKR', LR: 'LRD', LS: 'LSL', LT: 'EUR',
  LU: 'EUR', LV: 'EUR', LY: 'LYD', MA: 'MAD', MC: 'EUR', MD: 'MDL', ME: 'EUR', MF: 'EUR',
  MG: 'MGA', MH: 'USD', MK: 'MKD', ML: 'XOF', MM: 'MMK', MN: 'MNT', MO: 'MOP', MP: 'USD',
  MQ: 'EUR', MR: 'MRU', MS: 'XCD', MT: 'EUR', MU: 'MUR', MV: 'MVR', MW: 'MWK', MX: 'MXN',
  MY: 'MYR', MZ: 'MZN', NA: 'NAD', NC: 'XPF', NE: 'XOF', NF: 'AUD', NG: 'NGN', NI: 'NIO',
  NL: 'EUR', NO: 'NOK', NP: 'NPR', NR: 'AUD', NU: 'NZD', NZ: 'NZD', OM: 'OMR', PA: 'PAB',
  PE: 'PEN', PF: 'XPF', PG: 'PGK', PH: 'PHP', PK: 'PKR', PL: 'PLN', PM: 'EUR', PN: 'NZD',
  PR: 'USD', PS: 'ILS', PT: 'EUR', PW: 'USD', PY: 'PYG', QA: 'QAR', RE: 'EUR', RO: 'RON',
  RS: 'RSD', RU: 'RUB', RW: 'RWF', SA: 'SAR', SB: 'SBD', SC: 'SCR', SD: 'SDG', SE: 'SEK',
  SG: 'SGD', SH: 'SHP', SI: 'EUR', SK: 'EUR', SL: 'SLE', SM: 'EUR', SN: 'XOF', SO: 'SOS',
  SR: 'SRD', SS: 'SSP', ST: 'STN', SV: 'USD', SX: 'XCG', SY: 'SYP', SZ: 'SZL', TC: 'USD',
  TD: 'XAF', TG: 'XOF', TH: 'THB', TJ: 'TJS', TK: 'NZD', TL: 'USD', TM: 'TMT', TN: 'TND',
  TO: 'TOP', TR: 'TRY', TT: 'TTD', TV: 'AUD', TW: 'TWD', TZ: 'TZS', UA: 'UAH', UG: 'UGX',
  US: 'USD', UY: 'UYU', UZ: 'UZS', VA: 'EUR', VC: 'XCD', VE: 'VES', VG: 'USD', VI: 'USD',
  VN: 'VND', VU: 'VUV', WF: 'XPF', WS: 'WST', XK: 'EUR', YE: 'YER', YT: 'EUR', ZA: 'ZAR',
  ZM: 'ZMW', ZW: 'ZWG',
}

// Everywhere else uses km, litres and L/100 km.
const DEFAULT_UNITS = {
  us:    ['US', 'AS', 'BS', 'BZ', 'GU', 'MP', 'VI'],
  uk:    ['GB', 'GG', 'IM', 'JE'],
  kmpl:  ['BD', 'BR', 'CL', 'ID', 'IN', 'JP', 'KR', 'LK', 'MX', 'NP', 'PH', 'PK', 'TH', 'TW'],
  kmgal: ['CO', 'DO', 'EC', 'GT', 'HN', 'HT', 'LR', 'PE', 'SV'],
}
const UNITS_BY_COUNTRY = Object.fromEntries(
  Object.entries(DEFAULT_UNITS).flatMap(([units, codes]) => codes.map(code => [code, units])))

// "Petrol", "gasoline" and "gas" all mean this, but only these places say "gas"
const SAYS_GAS = new Set(['US', 'AS', 'CA', 'GU', 'MP', 'PH', 'PR', 'VI'])

export const COUNTRY_CODES  = Object.keys(CURRENCY)
export const CURRENCY_CODES = [...new Set(Object.values(CURRENCY))].sort()

export const isCountry  = code => Object.hasOwn(CURRENCY, code ?? '')
export const isCurrency = code => /^[A-Z]{3}$/.test(code ?? '')
export const isUnits    = key => Object.hasOwn(UNITS, key ?? '')

export const currencyOf = country => CURRENCY[country]
export const unitsOf    = country => UNITS_BY_COUNTRY[country] ?? 'metric'
export const fuelWord   = country => (SAYS_GAS.has(country) ? 'gas' : 'fuel')

let names
export const countryName = code => (names ??= new Intl.DisplayNames(['en'], { type: 'region' })).of(code)

// Other names people search for, beyond each country's English name
const OTHER_NAMES = {
  AE: ['UAE', 'Emirates', 'Dubai'], BA: ['Bosnia'], CD: ['DRC', 'Congo Kinshasa'], CG: ['Congo Brazzaville'],
  CI: ['Ivory Coast'], CZ: ['Czech Republic'], GB: ['UK', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  KP: ['North Korea'], KR: ['South Korea', 'Korea'], NL: ['Holland'], RU: ['Russia'], SZ: ['Swaziland'],
  TR: ['Turkey'], US: ['USA', 'America', 'United States of America'], VA: ['Vatican'], VN: ['Vietnam'],
}

// Every name a country goes by, for searching
export const countryNames = code => [countryName(code), ...(OTHER_NAMES[code] ?? [])]

// Places with their own currency or units that OpenStreetMap files under another country.
const FILED_ELSEWHERE = new Set(['US-AS', 'US-GU', 'US-MP', 'US-PR', 'US-VI', 'CN-HK', 'CN-MO'])

// The country code for an OpenStreetMap address, or null.
export function countryFromAddress(address) {
  const territory = Object.entries(address)
    .find(([key, value]) => key.startsWith('ISO3166-2') && FILED_ELSEWHERE.has(value))?.[1].slice(3)
  const code = territory ?? address.country_code?.toUpperCase()
  return isCountry(code) ? code : null
}
