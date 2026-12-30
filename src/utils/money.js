// money.js — every amount on the page is formatted here.

const LOCALE = 'en-US'

const formats = new Map()
function format(currency, digits, currencyDisplay) {
  const key = `${currency}|${digits}|${currencyDisplay}`
  if (!formats.has(key)) {
    formats.set(key, new Intl.NumberFormat(LOCALE, {
      style: 'currency', currency, currencyDisplay,
      ...(digits === undefined ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    }))
  }
  return formats.get(key)
}

const symbolIn = (currency, display) =>
  format(currency, undefined, display).formatToParts(0).find(p => p.type === 'currency').value

// Several currencies write themselves "$", "£", "¥" or "kr". Only the best known
// one gets the bare symbol; the rest keep a longer one ("A$", "CN¥", "SEK").
const SHARED = { $: 'USD', '£': 'GBP', '¥': 'JPY', '₩': 'KRW', Rs: 'PKR', kr: null }

function display(currency) {
  const short = symbolIn(currency, 'narrowSymbol')
  return Object.hasOwn(SHARED, short) && SHARED[short] !== currency ? 'symbol' : 'narrowSymbol'
}

export const currencySymbol = currency => symbolIn(currency, display(currency))

// Decimals a currency uses: 2 for dollars, 0 for yen and CFA francs, 3 for Kuwaiti dinars.
export const currencyDigits = currency =>
  format(currency, undefined, 'code').resolvedOptions().maximumFractionDigits

// "12.50" — no symbol or commas, for payment links and share links.
export const plainAmount = (amount, currency = 'USD') => amount.toFixed(currencyDigits(currency))

// "$12.50", "₦18,500.00", "F CFA 4,300". Rounds through plainAmount, so what the
// page shows always matches what a payment link asks for. (Intl alone rounds
// 1.005 up where toFixed rounds it down.)
export function formatMoney(amount, currency = 'USD') {
  return format(currency, currencyDigits(currency), display(currency)).format(Number(plainAmount(amount, currency)))
}

// A pump price. Small prices per litre get the third decimal that filling
// stations show: "€1.789".
export function formatUnitPrice(price, currency = 'USD', volume = 'gal') {
  const digits = volume === 'L' && price < 10 ? 3 : currencyDigits(currency)
  return format(currency, digits, display(currency)).format(Number(price.toFixed(digits)))
}

// Currencies too new for some browsers to have a name for
const NEW_NAMES = { SLE: 'Sierra Leonean Leone', XCG: 'Caribbean Guilder', ZWG: 'Zimbabwe Gold' }

let names
export const currencyName = currency =>
  NEW_NAMES[currency] ?? (names ??= new Intl.DisplayNames([LOCALE], { type: 'currency' })).of(currency)
