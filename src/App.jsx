// App.jsx — Root component: the entire Split Tank calculator
//
// This file owns all calculator state and wires every feature together.
// Everything the user sees and interacts with lives here. No sign-in is
// required or offered — all state lives in this component and in the URL.
//
// ── WHERE DATA COMES FROM ─────────────────────────────────────────────────────
//  api/fuelEconomy.js   → year/make/model/trim dropdowns + MPG figures
//                          (calls FuelEconomy.gov REST API in a 5-step cascade)
//  api/gasPrice.js      → live $/gallon from EIA weekly data with 24-hr cache
//                          Falls back to data/gasPrices.js when API unavailable
//  data/gasPrices.js    → hardcoded state-average prices used as offline fallback
//                          Applied to data/tollRates.js base rates in estimateTolls()
//  data/tollRates.js    → per-state toll event cost (base year: 2024 calibration)
//
// ── HOW RESULTS ARE COMPUTED ──────────────────────────────────────────────────
//  1. miles (from route or manual input)
//  2. gasPrice (live EIA → fallback static → user manual override)
//  3. mpg (FuelEconomy.gov trim lookup OR manual entry OR city/highway blend
//     from OSRM speed annotations)
//  4. tollAmount (Overpass API toll booth nodes × inflated per-state rate)
//  5. liveResult (derived from 1–4 every render — no button press needed)
//
// ── COMPONENT TREE ────────────────────────────────────────────────────────────
//  App
//   ├─ RoadHero          (decorative banner SVG)
//   ├─ Combobox ×4       (year / make / model / trim inputs)
//   ├─ PaymentButtons    (Venmo / Cash App / Zelle / Apple Pay deep links)
//   └─ RoadGallery       (three illustrated panels at page bottom)

import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { getYears, getMakes, getModels, getOptions, getVehicleMPG, estimateTankSize } from './api/fuelEconomy'
import { STATE_GAS_PRICES } from './data/gasPrices'      // offline fallback prices
import { getTollRate, TOLL_RATE_PER_MILE } from './data/tollRates'
import { fetchStateGasPrice, fetchAllStatePrices, metrosForState, metroForCounty } from './api/gasPrice'
import Combobox from './components/Combobox'               // custom typeahead input (replaces <datalist>)
import PlaceAutocomplete from './components/PlaceAutocomplete'
import { expandAcronym } from './data/acronyms'
import RoadHero from './components/RoadHero'               // decorative SVG banner
import SRoadLogo from './components/SRoadLogo'             // the "S Road" logo mark
import RoadGallery from './components/RoadGallery'         // three illustrated panels
import PaymentButtons from './components/PaymentButtons'   // Venmo/CashApp/Zelle/Apple Pay buttons
import NumberInput from './components/NumberInput'
import PassengerPicker from './components/PassengerPicker'
import SharedTripCard from './components/SharedTripCard'
import UnitsMenu from './components/UnitsMenu'
import RatePicker from './components/RatePicker'
import { buildSmsUrl } from './utils/sms'
import { isEmail, buildMailtoUrl, cleanHandle, venmoUrl, cashAppUrl } from './utils/contact'
import { computeSplit, resizeShares } from './utils/computeSplit'
import { buildShareParams, parseShareParams, MAX_PASSENGERS } from './utils/shareLink'
import { positive } from './utils/number'
import { currencyName, formatMoney, formatUnitPrice, plainAmount, currencySymbol } from './utils/money'
import { UNITS, entryInUS, entryText, fromUS, tripLength } from './utils/units'
import { useRates } from './api/rates'
import { dollarRate, formatDay, formatRate, KIND_NAMES, linkRateExpired, NO_CHOICE, pairRate, rateDetails, rateKind, rateOptions, tripRates } from './utils/rates'
import { loadPrefs, savePrefs, guessCountry, detectCountry } from './utils/region'
import { COUNTRY_CODES, countryName, countryFromAddress, currencyOf, unitsOf, isUnits, fuelWord } from './data/countries'
import { loadRemembered, saveRemembered, forgetRemembered } from './utils/remembered'
import { getStatesAtPoints } from './utils/stateLookup'
import { useNightMode } from './hooks/useNightMode'
import { mostCommonTrimIdx } from './utils/trimPopularity'
// Lazily loaded — pulled in only when the user first opens them
const GasPriceMap        = lazy(() => import('./components/GasPriceMap'))
const ElectricityRateMap = lazy(() => import('./components/ElectricityRateMap'))
const CurrencyConverter  = lazy(() => import('./components/CurrencyConverter'))
import './App.css'

// Dropdown text for a trim. The default is a guess from the engine and gearbox,
// not sales data, so it says so.
const trimLabel = (opts, i) =>
  opts.length > 1 && i === mostCommonTrimIdx(opts) ? `${opts[i].text} (best guess)` : opts[i].text

const COUNTRIES = COUNTRY_CODES
  .map(code => ({ code, name: countryName(code) }))
  .sort((a, b) => a.name.localeCompare(b.name))

export default function App() {

  // Auto night theme (7pm–6am) — see src/hooks/useNightMode.js
  const isNight = useNightMode()

  // The trip in the URL, if this page was opened from a shared link
  const [link] = useState(() => parseShareParams(window.location.search))
  const isSharedLink = link.miles !== ''

  // ── Country, currency and units ───────────────────────────────────────────
  // `country` is where the fuel is bought. It sets the currency and units unless
  // the person picked their own. A shared link keeps the ones the driver used.
  const [country, setCountry] = useState(() => (isSharedLink || link.state ? link.country : guessCountry()))
  const [prefs,   setPrefs]   = useState(() => isSharedLink
    ? { units: link.units, currencies: { [link.country]: link.currency }, totals: link.totals }
    : loadPrefs())
  // Where the visitor is. Their currency is the one totals start in, so someone
  // in the US planning a trip in Nigeria types naira and sees dollars. Unknown on
  // a shared link until the server answers.
  const [home, setHome] = useState(() => (isSharedLink ? null : guessCountry()))
  const currencyIn = code => prefs.currencies[code] ?? currencyOf(code)
  const currency = currencyIn(country)
  // Totals start in the normal currency of where the visitor is, not the one they
  // picked for typing prices, so typing naira on a US trip still shows dollars.
  // A totals currency the person picked wins.
  const totals   = prefs.totals ?? currencyOf(home)
  const units    = prefs.units ?? unitsOf(country)
  const unit     = UNITS[units]
  const symbol   = currencySymbol(currency)
  const money    = amount => formatMoney(amount, currency)
  const fuel     = fuelWord(country)                       // "gas" or "fuel"
  const Fuel     = fuel[0].toUpperCase() + fuel.slice(1)
  // The live state prices and toll estimates only fit trips bought in the US in dollars
  const usPrices = country === 'US' && currency === 'USD'
  // Set once the country came from a link or the person, so a slow answer about
  // their IP address can't change the page under them
  const countrySettled = useRef(isSharedLink || link.state !== '')

  // Numbers are stored exactly as typed, with the units and currency they were
  // typed in. A price typed in another currency counts as not typed, because
  // 18,500 naira must never show up as $18,500.
  const typed = text => { countrySettled.current = true; return { text, units, currency } }
  const inCurrency = entry => (entry?.currency === currency ? entry : null)

  // ── Trip state ────────────────────────────────────────────────────────────
  const [miles,         setMiles]         = useState(null)  // distance driven, one way
  const [routeMiles,    setRouteMiles]    = useState(null)  // distance from the last route lookup
  const [roundTrip,     setRoundTrip]     = useState(false) // double miles for return trip
  const [state,         setState]         = useState('')    // US state name
  // Three possible gas prices, most specific first: what the user typed, the
  // route's weighted average, the state/metro average. Keeping them apart means
  // dropping one always reveals the right next one.
  const [typedGas,      setTypedGas]      = useState(null)
  const [routeGas,      setRouteGas]      = useState(null)  // $/gal string, or null = no multi-state route
  const [averageGas,    setAverageGas]    = useState('')    // $/gal string
  const manualGas = inCurrency(typedGas)
  const gasEntry  = manualGas ?? (usPrices ? { text: routeGas ?? averageGas, units: 'us' } : null)
  const gasPrice  = entryText('price', gasEntry, units)
  const onRouteGas = manualGas === null && usPrices && routeGas !== null
  const [livePriceDate, setLivePriceDate]   = useState(null)  // "Apr 14" — when data was published
  const [livePriceLabel, setLivePriceLabel] = useState(null)  // "Los Angeles metro" — metro label
  const [livePriceSource, setLivePriceSource] = useState(null) // 'AAA' | 'EIA' | null

  // ── Car state (cascading dropdowns) ──────────────────────────────────────
  // Loading these in sequence: year → makes → models → options → MPG.
  // Each step only runs after the previous one completes.
  const [years,         setYears]         = useState([])
  const [year,          setYear]          = useState('')
  const [makes,         setMakes]         = useState([])
  const [loadingMakes,  setLoadingMakes]  = useState(false)
  const [make,          setMake]          = useState('')
  const [models,        setModels]        = useState([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [model,         setModel]         = useState('')
  const [options,       setOptions]       = useState([])    // trim/engine variants
  const [optionId,      setOptionId]      = useState('')    // selected trim's numeric ID
  const [optionText,    setOptionText]    = useState('')    // display text for typeable trim field
  const [mpgData,       setMpgData]       = useState(null)  // { city, highway, combined }
  const [mpgType,       setMpgType]       = useState('combined') // which MPG tab is active
  const [loadingMpg,    setLoadingMpg]    = useState(false)
  const [carError,      setCarError]      = useState('')

  // Manual MPG override (user types their own MPG instead of using the lookup)
  const [showManual,    setShowManual]    = useState(false)
  const [manualMpg,     setManualMpg]    = useState(null)

  // ── Crew state ────────────────────────────────────────────────────────────
  const [passengers,    setPassengers]   = useState(1)       // number of passengers (not driver)
  const [splitMode,     setSplitMode]    = useState('even')  // 'even' or 'cover'

  // ── Driver payment info ───────────────────────────────────────────────────
  const [venmoInput,   setVenmoInput]   = useState('')
  const [cashAppInput, setCashAppInput] = useState('')
  const [zelleInput,   setZelleInput]   = useState('')
  const [appleInput,   setAppleInput]   = useState('')
  const venmo   = cleanHandle(venmoInput)
  const cashApp = cleanHandle(cashAppInput)
  const zelle   = zelleInput.trim()
  const apple   = appleInput.trim()

  // ── Remember on this device ───────────────────────────────────────────────
  // Never used on a shared link: those handles belong to the trip's driver, so
  // mixing in the viewer's own would send the payment to the wrong person.
  const [remembering,  setRemembering]  = useState(() => !isSharedLink && loadRemembered() !== null)
  const [saveFailed,   setSaveFailed]   = useState(false)
  const pendingCarRef = useRef(null)   // saved car still being stepped through the dropdowns

  // ── Passenger phone numbers for payment requests ──────────────────────────
  const [passengerContacts, setPassengerContacts] = useState([''])  // phone or email, per row
  const [openedRequests,    setOpenedRequests]    = useState(new Set())  // rows whose message was opened

// ── Tolls ─────────────────────────────────────────────────────────────────
  const [typedTolls,       setTypedTolls]       = useState(null)
  const manualTolls = inCurrency(typedTolls)?.text ?? null
  const [tollVehicleType,  setTollVehicleType]  = useState('2AxlesAuto')
  const [storedRouteCoords,setStoredRouteCoords]= useState(null)
  const [tollResult,       setTollResult]       = useState(null)  // { coords, type, amount } of the last estimate
  // An estimate only counts for the route and vehicle it was made for
  const tollsReady     = tollResult !== null && tollResult.coords === storedRouteCoords && tollResult.type === tollVehicleType
  const tollStatus     = !storedRouteCoords || !usPrices ? 'idle' : !tollsReady ? 'loading' : tollResult.amount === null ? 'failed' : 'done'
  const estimatedTolls = tollStatus === 'done' ? String(tollResult.amount) : null
  const tolls          = manualTolls ?? estimatedTolls ?? ''
  const tollsEstimated = manualTolls === null && estimatedTolls !== null

  // ── Route / address lookup ────────────────────────────────────────────────
  const [tripFrom,     setTripFrom]     = useState('')
  const [tripTo,       setTripTo]       = useState('')
  const [fromCoords,   setFromCoords]   = useState(null)  // {lat,lon} pre-resolved by autocomplete
  const [toCoords,     setToCoords]     = useState(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError,   setRouteError]   = useState('')
  const [cityRatio,    setCityRatio]    = useState(null) // 0–1 fraction that is city driving; null = not calculated
  const [editingMiles,    setEditingMiles]    = useState(false) // typing over the route distance
  const [routeSegments,   setRouteSegments]   = useState([])   // [{ state, miles, gasPrice }] — multi-state breakdown
  const [detectingStates, setDetectingStates] = useState(false)
  const segments = usPrices ? routeSegments : []
  const [tankSize,        setTankSize]        = useState(null) // optional, for the pit-stop calc

  // EIA metro area code (e.g. 'Y05LA'), or '' for the state average
  const [metro, setMetro] = useState('')

  // ── Geolocation state ─────────────────────────────────────────────────────
  const [detectingLocation,    setDetectingLocation]    = useState(false)
  const [detectingAddressLoc,  setDetectingAddressLoc]  = useState(false)
  const [detectedLocation,     setDetectedLocation]     = useState(null) // { city, county, state, country }
  const [locationError,        setLocationError]        = useState(null)
  const [locationDenied,       setLocationDenied]       = useState(false) // true when blocked by settings
  const [showManualState,      setShowManualState]      = useState(false)

  // ── Map + UI state ────────────────────────────────────────────────────────
  const [showConverter, setShowConverter] = useState(window.location.hash === '#converter')
  const [showMap,     setShowMap]     = useState(false)
  const [mapMode,     setMapMode]     = useState('gas')  // 'gas' | 'electric'
  const [mapPrices,   setMapPrices]   = useState(null)   // live EIA prices for all 50 states

  const previewBlobRef = useRef(null)
  const routeRunRef    = useRef(0)   // bumped to make a running route lookup's late results be ignored

  // ── EV mode ───────────────────────────────────────────────────────────────
  const [isEV,           setIsEV]           = useState(false)
  const [typedRate,      setTypedRate]      = useState(null)
  const electricityRate = inCurrency(typedRate)?.text ?? (usPrices ? '0.16' : '')  // per kWh
  const [milesPerKwh,    setMilesPerKwh]    = useState(null)

  // ── Custom split percentages (one per passenger) ──────────────────────────
  const [customShares, setCustomShares] = useState([])
  const [sharesEdited, setSharesEdited] = useState(false)  // someone typed a share themselves
  // Which passenger row the "Send your share" button below represents, in
  // custom-split mode — there's no per-user login, so the viewer has to say
  // which passenger they are before we can show them the right amount.
  const [viewerShareIdx, setViewerShareIdx] = useState(null)  // null = not picked yet

  // ── UI feedback state ─────────────────────────────────────────────────────
  const [copyStatus, setCopyStatus] = useState(null)  // null | 'copied' | 'failed'

  // ── Side effects ──────────────────────────────────────────────────────────

  // Pre-load share image so navigator.share() can be called synchronously
  // (iOS invalidates the user gesture if we await inside the share handler).
  useEffect(() => {
    fetch('/share-card.jpg').then(r => r.blob()).then(b => { previewBlobRef.current = b }).catch(() => {})
  }, [])

  // Restore calculator state from URL query params on mount.
  // Enables shareable links — e.g. splittank.com?m=150&st=Illinois&p=3
  useEffect(() => {
    const fromLink = text => ({ text, units: link.units, currency: link.currency })
    if (link.miles) setMiles(fromLink(link.miles))
    setState(link.state)
    setPassengers(link.passengers)
    setSplitMode(link.splitMode)
    setRoundTrip(link.roundTrip)
    if (link.tolls) setTypedTolls(fromLink(link.tolls))
    if (link.isEV) {
      setIsEV(true)
      if (link.efficiency) setMilesPerKwh(fromLink(link.efficiency))
      if (link.electricityRate) setTypedRate(fromLink(link.electricityRate))
    } else {
      if (link.gasPrice) setTypedGas(fromLink(link.gasPrice))
      if (link.efficiency) { setShowManual(true); setManualMpg(fromLink(link.efficiency)) }
    }
    if (link.customShares.length) { setCustomShares(link.customShares); setSharesEdited(true) }
    if (link.venmo)   setVenmoInput(link.venmo)
    if (link.cashApp) setCashAppInput(link.cashApp)

    const saved = isSharedLink ? null : loadRemembered()
    if (!saved) return
    setVenmoInput(saved.venmo ?? '')
    setCashAppInput(saved.cashApp ?? '')
    setZelleInput(saved.zelle ?? '')
    setAppleInput(saved.apple ?? '')
    if (saved.car?.manualMpg) {
      setShowManual(true)
      // Saved without units before the site worked outside the US
      setManualMpg({ text: saved.car.manualMpg, units: isUnits(saved.car.units) ? saved.car.units : 'us' })
    } else if (saved.car?.year) {
      pendingCarRef.current = saved.car
      setYear(saved.car.year)
    }
  }, [link, isSharedLink])

  // Start in the country the visit comes from. Once the person has started
  // filling in the trip, a slow answer changes neither the country nor the
  // currency totals show in. A link settles the country from the start, but its
  // "About … in your currency" line still needs to know where the visitor is.
  useEffect(() => {
    const settledAtStart = countrySettled.current
    detectCountry().then(found => {
      if (countrySettled.current && !settledAtStart) return
      setHome(found ?? guessCountry())
      if (found && !countrySettled.current) setCountry(found)
    })
  }, [])

  // Keep one custom share per passenger.
  useEffect(() => {
    if (splitMode !== 'custom' || passengers === 0) return
    setCustomShares(prev => resizeShares(prev, passengers, sharesEdited))
  }, [passengers, splitMode, sharesEdited])

  // ── Share helpers ──────────────────────────────────────────────────────────

  // The rate a new link carries: a street one also names its sources and, for
  // Mansa, when it was read, so the link can tell when it has to stop using it.
  function linkRate() {
    if (kind === 'own') return { ...tripRate, kind, date: null }
    const details = rateDetails(rates, currency, rateTarget, kind)
    return { ...tripRate, kind, date: details.date, ...(kind === 'street' && { sources: details.sources, takenAt: details.takenAt }) }
  }

  // Build a URL that opens the calculator with this trip filled in.
  function buildShareURL() {
    // Extra decimals on anything converted, so the passenger's total matches exactly
    const params = buildShareParams({
      country, currency, units, totals: shownIn,
      rate: shownIn !== currency || (currency !== 'USD' && (venmo || cashApp) && canPayDollars)
        ? linkRate()
        : null,
      miles: entryText('distance', miles, units, 8),
      gasPrice: entryText('price', gasEntry, units, 8),
      state, isEV, electricityRate, passengers, splitMode, customShares,
      roundTrip, tolls,
      efficiency: fromUS(isEV ? 'ev' : 'economy', liveResult?.efficiency, units),
      // These apps only send dollars
      venmo: canPayDollars ? venmo : '', cashApp: canPayDollars ? cashApp : '',
      perPerson: liveResult && liveResult.perPerson * toShown,
    })
    return `${window.location.origin}${window.location.pathname}${params ? `?${params}` : ''}`
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(buildShareURL())
      setCopyStatus('copied')
      setTimeout(() => setCopyStatus(null), 3000)
    } catch {
      setCopyStatus('failed')   // shows the link so it can be copied by hand
    }
  }

  function shareResult() {
    if (!liveResult) return
    const shareUrl = buildShareURL()
    // Use pre-loaded blob so this stays synchronous — iOS voids the user
    // gesture if we await inside the handler, causing canShare to fail.
    const blob = previewBlobRef.current
    if (blob && navigator.canShare) {
      const file = new File([blob], 'splittank.jpg', { type: 'image/jpeg' })
      if (navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], text: shareUrl }).catch(err => {
          if (err.name === 'AbortError') return   // closed the share sheet on purpose
          navigator.share({ title: 'Split Tank', url: shareUrl }).catch(() => {})
        })
        return
      }
    }
    navigator.share({ title: 'Split Tank', url: shareUrl }).catch(() => {})
  }

  // Build and open a pre-filled SMS or email to a passenger asking them to pay
  // their share — routed by what the driver typed, same "phone or email"
  // pattern the Zelle field already uses. Picks the best available payment
  // method: Venmo > Cash App > generic.
  // Includes trip context (miles, car) so passengers know exactly what they're paying for.
  // `idx` is this passenger's row index in the "Request from passengers" list —
  // in custom-split mode each passenger owes a different amount (customAmounts[idx]),
  // so it must NOT fall back to result.perPerson, which is only passenger 0's share.
  function sendPaymentRequest(contact, result, idx) {
    const owed     = result.splitMode === 'custom'
      ? (result.customAmounts?.[idx] ?? result.perPerson)
      : result.perPerson
    const dollars  = canPayDollars ? owed * toDollars : null   // the payment apps read any number as dollars
    const amount   = dollars && plainAmount(dollars)
    const tripInfo = `${tripLength(Math.round(fromUS('distance', result.miles, units)), units)} trip, ${result.mpg} ${result.isEV ? unit.evName : unit.economyName}`
    const inApp    = dollars && (venmo || cashApp || zelle)
    let msg = `Hey! Your ${fuel} share for our ${tripInfo} is ${show(owed)}${inApp && shownIn !== 'USD' ? ` (${formatMoney(dollars)})` : ''}. `
    if (inApp && venmo) {
      msg += `Tap to pay on Venmo: ${venmoUrl(venmo, amount)} — or search @${venmo} in the Venmo app.`
    } else if (inApp && cashApp) {
      msg += `Tap to pay on Cash App: ${cashAppUrl(cashApp, amount)} — or search $${cashApp} in Cash App.`
    } else if (inApp) {
      msg += `You can Zelle me at ${zelle} — calculated on Split Tank (splittank.com)`
    } else {
      msg += `Pay me back when you get a chance — calculated on Split Tank (splittank.com)`
    }
    window.location.href = isEmail(contact)
      ? buildMailtoUrl(contact, `Your ${fuel} share: ${show(owed)}`, msg)
      : buildSmsUrl(contact, msg)
  }

  // ── Route calculator ──────────────────────────────────────────────────────

  // Geocodes a single query string with five levels of fallback.
  // Level 1: exact query → Nominatim → Photon
  // Level 2: exact query → Mapbox (if VITE_MAPBOX_TOKEN is set)
  // Level 3: exact query → Census proxy (/api/geocode — server-side, no CORS issues)
  // Level 4: strip house number → Nominatim → Photon
  // Level 5: city + state only → Nominatim → Photon
  async function geocode(rawQuery) {
    const query = expandAcronym(rawQuery) ?? rawQuery
    async function tryNominatim(q) {
      try {
        const res  = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`,
          { headers: { 'Accept-Language': 'en' } }
        )
        const data = await res.json()
        if (data?.[0]) return { lat: data[0].lat, lon: data[0].lon }
      } catch {}
      return null
    }

    async function tryPhoton(q) {
      try {
        const res    = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lang=en`
        )
        const data   = await res.json()
        const coords = data?.features?.[0]?.geometry?.coordinates
        if (coords) return { lat: String(coords[1]), lon: String(coords[0]) }
      } catch {}
      return null
    }

    // Mapbox Search Box v1 — same engine as the autocomplete dropdown.
    // Best for POIs (nightclubs, colleges, landmarks) since v5 geocoding excludes them.
    async function tryMapboxSearchBox(q) {
      const token = import.meta.env.VITE_MAPBOX_TOKEN
      if (!token) return null
      try {
        const session = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))
        const suggestRes = await fetch(
          `https://api.mapbox.com/search/searchbox/v1/suggest` +
          `?q=${encodeURIComponent(q)}&access_token=${token}&session_token=${session}` +
          `&types=address,poi,place&limit=5&language=en&country=us`
        )
        const suggestData = await suggestRes.json()
        const suggestions = suggestData.suggestions ?? []
        // Prefer a POI over a generic city/place — e.g. "Aero Orlando" should resolve
        // to the venue, not the city of Orlando which Mapbox ranks first.
        const suggestion = suggestions.find(s => s.feature_type === 'poi') ?? suggestions[0]
        if (!suggestion?.mapbox_id) return null
        const retrieveRes = await fetch(
          `https://api.mapbox.com/search/searchbox/v1/retrieve/${suggestion.mapbox_id}` +
          `?access_token=${token}&session_token=${session}`
        )
        const retrieveData = await retrieveRes.json()
        const feature = retrieveData.features?.[0]
        if (!feature) return null
        const [lon, lat] = feature.geometry.coordinates
        if (typeof lat !== 'number' || typeof lon !== 'number') return null
        return { lat, lon }
      } catch {}
      return null
    }

    // Mapbox v5 geocoding — addresses and places (not POIs).
    async function tryMapbox(q) {
      const token = import.meta.env.VITE_MAPBOX_TOKEN
      if (!token) return null
      try {
        const res  = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${token}&limit=1&types=address,place,poi&country=us`
        )
        const data = await res.json()
        const coords = data?.features?.[0]?.center
        if (coords) return { lat: String(coords[1]), lon: String(coords[0]) }
      } catch {}
      return null
    }

    // Census TIGER/Line via our Vercel proxy — covers every US street.
    // Called server-side to avoid the Census API's missing CORS headers.
    async function tryCensus(q) {
      try {
        const res  = await fetch(`/api/geocode?address=${encodeURIComponent(q)}`)
        if (!res.ok) return null
        const data = await res.json()
        if (data.lat) return { lat: String(data.lat), lon: String(data.lon) }
      } catch {}
      return null
    }

    // Validate result is within the contiguous US / Alaska / Hawaii bounding box.
    // Filters out wrong geocoding hits (e.g. "Bijou" resolving to a European city).
    function isUSCoord(c) {
      if (!c) return false
      const lat = parseFloat(c.lat), lon = parseFloat(c.lon)
      return lat >= 17 && lat <= 72 && lon >= -180 && lon <= -65
    }

    // Level 1: Mapbox Search Box v1 — handles POIs, nightclubs, colleges, venues
    const r0 = await tryMapboxSearchBox(query)
    if (r0 && isUSCoord(r0)) return r0

    // Level 2: OSM Nominatim / Photon
    const r1 = await tryNominatim(query) ?? await tryPhoton(query)
    if (r1 && isUSCoord(r1)) return r1

    // Level 3: Mapbox v5 (addresses + places + POIs, US-filtered)
    const r2 = await tryMapbox(query)
    if (r2 && isUSCoord(r2)) return r2

    // Level 4: Census proxy (authoritative for every US street)
    const r3 = await tryCensus(query)
    if (r3 && isUSCoord(r3)) return r3

    // Level 5: strip leading house number ("2631 Clapham Ln, City, ST" → "Clapham Ln, City, ST")
    const withoutNumber = query.replace(/^\d+\s+/, '')
    if (withoutNumber !== query) {
      const r4 = await tryNominatim(withoutNumber) ?? await tryPhoton(withoutNumber)
      if (r4 && isUSCoord(r4)) return r4
    }

    // Level 6: city + state only — extract last two comma-separated parts
    const parts = query.split(',').map(s => s.trim()).filter(Boolean)
    if (parts.length >= 2) {
      const cityState = parts.slice(-2).join(', ')
      if (cityState !== query) {
        const r5 = await tryNominatim(cityState) ?? await tryPhoton(cityState)
        if (r5 && isUSCoord(r5)) return r5
      }
    }

    return null
  }

  // Estimates toll costs for a route.
  // Primary:  TomTom Routing API — detects toll road sections, estimates cost by mileage.
  //           Requires TOMTOM_KEY in Vercel env vars (server-side only).
  // Fallback: OSM node + way detection with per-event/per-mile rates.
  async function estimateTolls(routeCoords, vehicleType = tollVehicleType) {
    if (!routeCoords?.length) return null

    // ── Primary: TomTom (toll road detection for exact origin→destination) ──
    try {
      const first = routeCoords[0]
      const last  = routeCoords[routeCoords.length - 1]
      const r = await fetch('/api/tolls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromLat: first[1], fromLon: first[0],
          toLat:   last[1],  toLon:   last[0],
          vehicleType,
        }),
      })
      if (r.ok) {
        const data = await r.json()
        if (data.tollMiles != null) {
          const baseRate = TOLL_RATE_PER_MILE[vehicleType] ?? TOLL_RATE_PER_MILE['2AxlesAuto']
          return parseFloat((data.tollMiles * baseRate).toFixed(2))
        }
      }
    } catch {}

    // ── Fallback: OSM node + way detection ────────────────────────────────
    const lats = routeCoords.map(c => c[1])
    const lons = routeCoords.map(c => c[0])
    const s = Math.min(...lats) - 0.05, n = Math.max(...lats) + 0.05
    const w = Math.min(...lons) - 0.05, e = Math.max(...lons) + 0.05

    const shortRoute = (n - s) < 3 && (e - w) < 3

    const mid = routeCoords[Math.floor(routeCoords.length / 2)]
    const [overpassRes, geoRes] = await Promise.all([
      fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: `[out:json][timeout:30];
(
  node["barrier"="toll_booth"](${s},${w},${n},${e});
  node["barrier"="toll_gantry"](${s},${w},${n},${e});
  node["highway"="toll_booth"](${s},${w},${n},${e});
  node["toll"="yes"](${s},${w},${n},${e});
  node["barrier"="payment_point"](${s},${w},${n},${e});
${shortRoute ? `  way["toll"="yes"](${s},${w},${n},${e});` : ''}
);
out geom;`,
      }),
      fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${mid[1]}&lon=${mid[0]}&format=json`,
        { headers: { 'Accept-Language': 'en' } }
      ).catch(() => null),
    ])

    const elements = (await overpassRes.json()).elements || []
    if (!elements.length) return 0

    const geoData   = geoRes ? await geoRes.json().catch(() => null) : null
    const stateName = geoData?.address?.state ?? null
    const ratePerEvent = getTollRate(stateName)

    const NEAR = 0.002    // ~200 m — must be very close to route to count
    const CLUSTER = 0.001 // ~100 m — nearby booths in same plaza = one event

    // ── Toll nodes: physical booths ────────────────────────────────────────
    const nearNodes = elements
      .filter(el => el.type === 'node')
      .filter(pt => routeCoords.some(([lon, lat]) =>
        Math.abs(pt.lat - lat) < NEAR && Math.abs(pt.lon - lon) < NEAR
      ))
    const events = []
    for (const pt of nearNodes) {
      if (!events.some(ev => Math.abs(ev.lat - pt.lat) < CLUSTER && Math.abs(ev.lon - pt.lon) < CLUSTER))
        events.push(pt)
    }
    const nodeCost = events.length * ratePerEvent

    // ── Toll ways: electronically-tolled highway segments ──────────────────
    // For each way, find its geometry points that sit near the route,
    // sum the distances between consecutive on-route points → miles of toll road.
    const PER_MILE_RATE = 0.10  // ~$0.10/mile US average
    let wayMiles = 0
    for (const el of elements.filter(el => el.type === 'way')) {
      const onRoute = (el.geometry || []).filter(pt =>
        routeCoords.some(([lon, lat]) =>
          Math.abs(pt.lat - lat) < NEAR && Math.abs(pt.lon - lon) < NEAR
        )
      )
      if (onRoute.length < 2) continue
      for (let i = 1; i < onRoute.length; i++) {
        const dlat = onRoute[i].lat - onRoute[i - 1].lat
        const dlon = onRoute[i].lon - onRoute[i - 1].lon
        wayMiles += Math.sqrt(dlat * dlat + dlon * dlon) * 69
      }
    }
    const wayCost = wayMiles * PER_MILE_RATE

    const total = nodeCost + wayCost
    return total > 0 ? parseFloat(total.toFixed(2)) : 0
  }

  // Sample points along the OSRM route, resolve each to a US state, fetch
  // per-state live gas prices, and return weighted-average price across the whole route.
  // Picking both places from the suggestions is enough to start; typed text
  // waits for Enter or the button.
  useEffect(() => {
    if (fromCoords && toCoords) fetchRoute()
  }, [fromCoords, toCoords]) // eslint-disable-line react-hooks/exhaustive-deps

  function averagePrice(segments) {
    const total = segments.reduce((sum, s) => sum + s.miles, 0) || 1
    return segments.reduce((sum, s) => sum + (s.gasPrice ?? 0) * s.miles, 0) / total
  }

  async function detectRouteStates(coords, totalMiles) {
    if (!coords?.length || coords.length < 2) return null

    // Sample up to 14 evenly-spaced coordinate pairs from the dense geometry array.
    const N    = Math.min(14, coords.length)
    const step = (coords.length - 1) / (N - 1)
    const samples = Array.from({ length: N }, (_, i) =>
      coords[Math.min(Math.round(i * step), coords.length - 1)]
    )

    // Point-in-state lookup against the US states topology, done fully
    // client-side — no per-point network calls, so no risk of hitting
    // Nominatim's 1 req/sec rate limit with up to 14 parallel samples.
    // Falls back to Nominatim reverse-geocoding if the topology can't be
    // loaded (e.g. the CDN is unreachable).
    let stateNames
    try {
      stateNames = await getStatesAtPoints(samples)
    } catch {
      stateNames = await Promise.all(
        samples.map(([lon, lat]) =>
          fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&zoom=5`,
            { headers: { 'Accept-Language': 'en' } }
          )
            .then(r => r.json())
            .then(d => d?.address?.state ?? null)
            .catch(() => null)
        )
      )
    }

    // Collapse consecutive same-state runs into segments with a sample count.
    const rawSegs = []
    let cur = stateNames[0], start = 0
    for (let i = 1; i < stateNames.length; i++) {
      if (stateNames[i] && stateNames[i] !== cur) {
        rawSegs.push({ state: cur, count: i - start })
        cur = stateNames[i]; start = i
      }
    }
    rawSegs.push({ state: cur, count: stateNames.length - start })

    // Keep only segments whose state name exists in our gas-price lookup.
    const valid = rawSegs.filter(s => s.state && STATE_GAS_PRICES[s.state])
    if (!valid.length) return null

    // Apportion total miles proportionally across recognised segments.
    const totalCount = valid.reduce((s, x) => s + x.count, 0)
    const withMiles  = valid.map(s => ({
      state: s.state,
      miles: Math.round(totalMiles * s.count / totalCount),
    }))

    // Fetch live gas prices for every unique state in parallel.
    const uniqueStates = [...new Set(withMiles.map(s => s.state))]
    const priceMap = {}
    await Promise.all(uniqueStates.map(async st => {
      const r = await fetchStateGasPrice(st).catch(() => null)
      priceMap[st] = r?.price ?? STATE_GAS_PRICES[st] ?? null
    }))

    const segments = withMiles.map(s => ({
      state:    s.state,
      miles:    s.miles,
      gasPrice: priceMap[s.state],
    }))

    // Weighted-average price weighted by miles fraction in each state.
    const weightedPrice = averagePrice(segments)

    return { segments, weightedPrice: parseFloat(weightedPrice.toFixed(3)) }
  }

  // Drop everything that came from the last route. Values the user typed stay.
  function clearRoute() {
    routeRunRef.current++
    if (miles === routeMiles) setMiles(null)
    setRouteMiles(null)
    setEditingMiles(false)
    setRouteGas(null)
    setStoredRouteCoords(null)   // also clears the toll estimate
    setCityRatio(null)
    setRouteSegments([])
    setDetectingStates(false)
    setRouteLoading(false)
    setRouteError('')
  }

  async function fetchRoute() {
    if (!tripFrom.trim() || !tripTo.trim()) return
    clearRoute()
    const run = routeRunRef.current
    const isStale = () => run !== routeRunRef.current
    setRouteLoading(true)
    try {
      // Use autocomplete-resolved coords directly when available — skips the geocoding chain
      const [from, to] = await Promise.all([
        fromCoords ? Promise.resolve(fromCoords) : geocode(tripFrom),
        toCoords   ? Promise.resolve(toCoords)   : geocode(tripTo),
      ])
      if (isStale()) return
      if (!from || !to) {
        setRouteError(country === 'US'
          ? "Couldn't find one or both locations. Try adding a city or state, or use a well-known landmark name."
          : "Couldn't find one or both locations. Pick them from the suggestions, or type the distance below.")
        return
      }
      // overview=full gives a dense coordinate list (one point per road segment)
      // so the proximity check in estimateTolls can actually hit toll booth nodes.
      // overview=simplified produces ~50 sparse points for a 300-mile trip,
      // leaving multi-mile gaps that swallow every toll booth between them.
      const routeRes = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson&annotations=speed,distance`
      )
      const routeData = await routeRes.json()
      if (isStale()) return
      if (routeData.code !== 'Ok' || !routeData.routes?.[0]) {
        setRouteError("Couldn't find a driving route between those addresses.")
        return
      }
      const route = routeData.routes[0]
      const totalMiles = route.distance / 1609.34
      const distance = { text: fromUS('distance', totalMiles, units).toFixed(1), units }
      setMiles(distance)
      setRouteMiles(distance)

      // Detect state boundaries along the route in the background so the UI
      // isn't blocked — state breakdown + weighted gas price appear once ready.
      setDetectingStates(true)
      detectRouteStates(route.geometry?.coordinates, totalMiles).then(result => {
        if (isStale()) return
        setDetectingStates(false)
        if (!result) return
        setRouteSegments(result.segments)
        if (result.segments[0]?.state) selectState(result.segments[0].state)
        // One state: the regular state average applies.
        if (result.segments.length > 1) setRouteGas(result.weightedPrice.toFixed(2))
      }).catch(() => { if (!isStale()) setDetectingStates(false) })

      // City/highway split from per-segment speed annotations.
      let hwyMeters = 0, totalMeters = 0
      route.legs.forEach(leg => {
        const ann = leg.annotation
        if (!ann?.speed || !ann?.distance) return
        ann.speed.forEach((s, i) => {
          const d = ann.distance[i] ?? 0
          totalMeters += d
          if (s > 22) hwyMeters += d
        })
      })
      if (totalMeters > 0) setCityRatio(1 - hwyMeters / totalMeters)

      // Starts the toll estimate (see the effect on storedRouteCoords)
      const coords = route.geometry?.coordinates
      if (coords?.length) setStoredRouteCoords(coords)
    } catch {
      if (!isStale()) setRouteError(`Route lookup failed. Try entering ${unit.distanceName} manually.`)
    } finally {
      if (!isStale()) setRouteLoading(false)
    }
  }

// Convert an EIA period string like "2026-04-14" into a readable "Apr 14"
  function formatEIADate(period) {
    if (!period) return null
    const [y, m, d] = period.split('-').map(Number)
    // new Date(year, month-1, day): month is 0-indexed in JS (January = 0)
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  // Where the fuel is bought. Its currency and units follow.
  function pickCountry(code) {
    countrySettled.current = true
    setCountry(code)
    if (code !== 'US') { setState(''); setMetro('') }
  }

  function updatePrefs(next) {
    countrySettled.current = true
    setPrefs(next)
    savePrefs(next)
  }

  // Switch state, keeping the metro area only if it also covers the new state.
  function selectState(name) {
    pickCountry('US')
    setState(name)
    setMetro(prev => metrosForState(name).some(m => m.code === prev) ? prev : '')
  }

  // Returns device/browser-specific steps for re-enabling location access.
  // Shown only when the permission is blocked — keeps the message actionable.
  function getLocationHint() {
    const ua = navigator.userAgent
    const isIOS     = /iPad|iPhone|iPod/.test(ua)
    const isAndroid = /Android/.test(ua)
    const isSafari  = /Safari/.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS/.test(ua)

    if (isIOS && isSafari)  return 'To fix: iPhone Settings → Privacy & Security → Location Services → Safari → "While Using"'
    if (isIOS)              return 'To fix: iPhone Settings → find your browser app → Location → "While Using"'
    if (isAndroid)          return 'To fix: tap the lock icon in your address bar → Permissions → Location → Allow'
    if (isSafari)           return 'To fix: Safari menu → Settings for This Website → Location → Allow'
    return 'To fix: click the lock icon in your address bar → Site settings → Location → Allow'
  }

  // Fill in the country, and the state in the US, from an OpenStreetMap address.
  // Returns false if it doesn't say enough.
  function applyLocation(addr = {}) {
    const code = countryFromAddress(addr)
    const stateName = code === 'US' ? addr.state : ''
    if (!code || (code === 'US' && !STATE_GAS_PRICES[stateName])) return false
    const county = addr.county || addr.city_district || null
    const city = addr.city || addr.town || addr.village || null
    pickCountry(code)
    setState(stateName)
    setMetro(stateName ? metroForCounty(county, stateName) : '')
    setDetectedLocation({ city, county, state: stateName, country: code })
    setShowManualState(false)
    return true
  }

  // Use the browser's Geolocation API to detect the user's location.
  // On iOS/Android, this prompts "Allow location access?".
  // We then reverse-geocode the coordinates to a state/county/city name
  // using the free Nominatim API from OpenStreetMap.
  async function detectLocation() {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by this browser.')
      return
    }

    // Reset denial flag each time the user tries again
    setLocationDenied(false)
    setLocationError(null)

    // Check the permission state before requesting — if already permanently denied,
    // the browser silently skips the prompt and jumps straight to the error callback,
    // leaving users confused about why it failed. Detecting 'denied' upfront lets us
    // show actionable settings instructions immediately.
    if ('permissions' in navigator) {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' })
        if (perm.state === 'denied') {
          setLocationError('Location access is blocked for this site.')
          setLocationDenied(true)
          setShowManualState(true)
          return
        }
      } catch { /* Permissions API not supported — fall through to normal request */ }
    }

    setDetectingLocation(true)

    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {  // success callback — receives { latitude, longitude }
        try {
          // Reverse geocoding: converts coordinates → human-readable address
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${coords.latitude}&lon=${coords.longitude}&format=json`,
            { headers: { 'Accept-Language': 'en' } }
          )
          const data = await res.json()
          if (!applyLocation(data.address)) {
            setLocationError('Could not determine your location. Select it manually below.')
            setShowManualState(true)
          }
        } catch {
          setLocationError('Location lookup failed. Select it manually below.')
          setShowManualState(true)
        }
        setDetectingLocation(false)
      },
      (err) => {  // error callback — called if user denies or OS blocks the request
        setDetectingLocation(false)
        if (err.code === 1) {
          // PERMISSION_DENIED: user tapped "Don't Allow" on this specific prompt
          setLocationError('Location access was denied.')
          setLocationDenied(true)
        } else {
          setLocationError('Could not get location. Select it manually below.')
        }
        setShowManualState(true)
      },
      { timeout: 10000, enableHighAccuracy: false }
    )
  }

  // Detect gas price state from the starting address instead of GPS.
  // Uses autocomplete-resolved coords when available; falls back to geocoding the text.
  async function detectLocationFromAddress() {
    if (!tripFrom.trim()) return
    setDetectingAddressLoc(true)
    setLocationError(null)
    try {
      const coords = fromCoords ?? await geocode(tripFrom)
      if (!coords) {
        setLocationError("Couldn't find that address. Try being more specific.")
        setShowManualState(true)
        setDetectingAddressLoc(false)
        return
      }
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${coords.lat}&lon=${coords.lon}&format=json`,
        { headers: { 'Accept-Language': 'en' } }
      )
      const data = await res.json()
      if (!applyLocation(data.address)) {
        setLocationError("Couldn't determine your location from that address.")
        setShowManualState(true)
      }
    } catch {
      setLocationError('Location lookup failed. Select it manually below.')
      setShowManualState(true)
    }
    setDetectingAddressLoc(false)
  }

  // Load the list of model years once on mount.
  useEffect(() => {
    getYears()
      .then(setYears)
      .catch(() => setCarError('Could not load vehicle data. Enter your fuel economy manually below.'))
  }, [])

  // Year → fetch makes; clear everything downstream.
  useEffect(() => {
    if (!year) return
    if (pendingCarRef.current?.year !== year) pendingCarRef.current = null   // picked another car
    setMake(''); setMakes([]); setModel(''); setModels([])
    setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    if (!years.includes(year)) return
    setLoadingMakes(true)
    getMakes(year)
      .then(list => {
        setMakes(list)
        if (list.includes(pendingCarRef.current?.make)) setMake(pendingCarRef.current.make)
      })
      .catch(() => setCarError('Could not load makes.'))
      .finally(() => setLoadingMakes(false))
  }, [year, years])

  // Make → fetch models; clear everything downstream.
  useEffect(() => {
    if (!make || !makes.includes(make)) return
    setModel(''); setModels([]); setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    setLoadingModels(true)
    getModels(year, make)
      .then(list => {
        setModels(list)
        if (list.includes(pendingCarRef.current?.model)) setModel(pendingCarRef.current.model)
      })
      .catch(() => setCarError('Could not load models.'))
      .finally(() => setLoadingModels(false))
  }, [make, makes])

  // Model → fetch trims and pick the likeliest one.
  useEffect(() => {
    if (!model || !models.includes(model)) return
    setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    setLoadingMpg(true)
    getOptions(year, make, model)
      .then(opts => {
        setOptions(opts)
        if (opts.length === 0) return setLoadingMpg(false)
        // Start on the saved trim, or the likeliest one so the MPG fills in
        const saved = opts.findIndex(o => o.value === pendingCarRef.current?.optionId)
        const best = saved === -1 ? mostCommonTrimIdx(opts) : saved
        pendingCarRef.current = null
        setOptionId(opts[best].value)
        setOptionText(trimLabel(opts, best))
      })
      .catch(() => {
        setCarError('Could not load trims.')
        setLoadingMpg(false)
      })
  }, [model, models])

  // Trim selected → fetch MPG/efficiency data.
  // For EVs: auto-switches to EV mode and pre-fills mi/kWh from EPA data.
  // For gas cars: switches back to gas mode if we were in EV mode.
  useEffect(() => {
    if (!optionId) return
    setLoadingMpg(true)
    getVehicleMPG(optionId, year)
      .then(data => {
        setMpgData(data)
        // A typed MPG (or one from a shared link) belongs to the previous car
        setShowManual(false)
        setManualMpg(null)
        if (data.isEV) {
          setIsEV(true)
          if (data.combMiPerKwh) setMilesPerKwh({ text: String(data.combMiPerKwh), units: 'us' })
        } else {
          setIsEV(false)
          if (!data.combined && !data.city && !data.highway) {
            setCarError('No fuel economy data for this vehicle. Enter it manually.')
          }
        }
      })
      .catch(() => setCarError('Could not load vehicle data. Enter values manually.'))
      .finally(() => setLoadingMpg(false))
  }, [optionId])

  function rememberedInfo() {
    const car = showManual && manualMpg?.text ? { manualMpg: manualMpg.text, units: manualMpg.units }
      : optionId ? { year, make, model, optionId }
      : null
    return { venmo, cashApp, zelle, apple, car: pendingCarRef.current ?? car }
  }

  // Keep the saved copy current while remembering is on.
  useEffect(() => {
    if (remembering) saveRemembered(rememberedInfo())
  }, [remembering, venmo, cashApp, zelle, apple, year, make, model, optionId, showManual, manualMpg]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch the live gas price whenever state, metro area, or EV-mode changes.
  // A typed or route price takes precedence over it. Skipped in EV mode
  // (electricity rate is entered manually). Including isEV in deps means toggling
  // EV off automatically re-fetches the state gas price.
  useEffect(() => {
    if (!state || isEV) return
    // Guards against a stale response overwriting a newer one: if state/metro
    // changes again before this fetch resolves, `cancelled` skips applying it.
    let cancelled = false
    setLivePriceDate(null)
    setLivePriceLabel(null)
    setLivePriceSource(null)
    fetchStateGasPrice(state, metro).then(result => {
      if (cancelled) return
      if (result) {
        setAverageGas(result.price.toFixed(2))
        setLivePriceDate(formatEIADate(result.period))
        setLivePriceLabel(result.label ?? null)
        setLivePriceSource(result.source ?? null)
      } else {
        setAverageGas(STATE_GAS_PRICES[state]?.toFixed(2) ?? '')
      }
    })
    return () => { cancelled = true }
  }, [state, metro, isEV])

  // Estimate tolls for each new route, and again when the vehicle type changes
  // (trucks pay different rates). `cancelled` drops a slow, outdated estimate.
  useEffect(() => {
    if (!storedRouteCoords || !usPrices) return
    let cancelled = false
    estimateTolls(storedRouteCoords, tollVehicleType)
      .catch(() => null)
      .then(amount => {
        if (!cancelled) setTollResult({ coords: storedRouteCoords, type: tollVehicleType, amount })
      })
    return () => { cancelled = true }
  }, [storedRouteCoords, tollVehicleType, usPrices]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch live prices for all 50 states once on mount so the heat map
  // shows EIA weekly data instead of the static fallback prices.
  useEffect(() => {
    fetchAllStatePrices().then(prices => { if (prices) setMapPrices(prices) })
  }, [])

  // ── Computed values ───────────────────────────────────────────────────────
  // The calculator itself runs in miles, US gallons and mpg whatever the page
  // shows, because the car data and state prices come that way.
  const activeMpg = () => {
    if (showManual && manualMpg?.text) return entryInUS('economy', manualMpg)
    if (!mpgData) return null
    return mpgData[mpgType] ?? null   // mpgType is 'city', 'highway', or 'combined'
  }

  const shownEconomy = mpg  => Number(fromUS('economy', mpg, units).toFixed(1))
  const economyLabel = unit.economyName.replace('mpg', 'MPG')
  const shownEV      = mpKw => Number(fromUS('ev', mpKw, units).toFixed(2))
  const pumpPrice    = perGallon =>
    `${formatUnitPrice(fromUS('price', perGallon, units), currency, unit.volumeName)}/${unit.volumeName}`

  // ── Exchange rate ─────────────────────────────────────────────────────────
  // Fuel and tolls are in `currency`. A rate is needed to show totals in another
  // one, and for payment apps, which only send US dollars.
  const appHandles    = Boolean(venmo || cashApp || zelle || apple)
  const needsRate     = totals !== currency || (appHandles && currency !== 'USD')
  const rateTarget    = totals === currency ? 'USD' : totals
  // A link keeps the driver's rate unless its source only allows that for a
  // day. Then the amount is worked out again from the local prices at today's
  // rate of the same kind, so what's shown and what the pay buttons ask for match.
  const [linkExpired] = useState(() => isSharedLink && linkRateExpired(link.rate))
  const usesLinkRate  = isSharedLink && currency === link.currency && !linkExpired
  // On a shared link the driver's rate is fixed; live ones only give the
  // passenger a rough figure in their own currency.
  const visitorCurrency = isSharedLink && home ? currencyOf(home) : null
  const wantsApprox   = visitorCurrency !== null && visitorCurrency !== totals
  const { rates, status: ratesStatus } = useRates(usesLinkRate ? wantsApprox : needsRate)
  const [rateChoice, setRateChoice] = useState(NO_CHOICE)   // with `pair`: a pick only counts for the currencies it was made for
  const ratePair      = `${currency}/${rateTarget}`
  const choice        = rateChoice.pair === ratePair ? rateChoice : NO_CHOICE
  const chooseRate    = next => setRateChoice({ ...next, pair: ratePair })
  const rateChoices   = rateOptions(rates, currency, rateTarget)
  // An expired link's rate is a street one: use today's street rate, or official without one
  const kind          = usesLinkRate ? link.rate.kind
    : linkExpired ? (rateChoices.street ? 'street' : rateChoices.official ? 'official' : null)
    : rateKind(rateChoices, choice)
  const tripRate      = usesLinkRate ? link.rate
    : needsRate ? tripRates(rates, currency, totals, kind, positive(choice.own))
    : { toTotals: 1, toUSD: currency === 'USD' ? 1 : null }
  // Until there's a rate, totals stay in the currency they were paid in
  const shownIn       = tripRate ? totals : currency
  const toShown       = tripRate?.toTotals ?? 1
  const show          = amount => formatMoney(amount * toShown, shownIn)
  const showBoth      = amount => (shownIn === currency ? show(amount) : `${show(amount)} (${money(amount)})`)
  const canPayDollars = dollarRate(currency, tripRate) !== null
  const toDollars     = dollarRate(currency, tripRate) ?? 1

  const liveResult = (() => {
    const m = entryInUS('distance', miles)
    if (!m) return null
    const effectiveMiles = roundTrip ? m * 2 : m

    let gallons, mpg, gasCost, effectiveGp

    if (isEV) {
      const eff  = entryInUS('ev', milesPerKwh)
      const rate = positive(electricityRate)
      if (!eff || !rate) return null
      gallons    = effectiveMiles / eff   // gallons = kWh in EV context
      mpg        = eff
      gasCost    = gallons * rate
      effectiveGp = rate
    } else {
      const gp = entryInUS('price', gasEntry)
      if (!gp) return null
      effectiveGp = gp

      if (cityRatio !== null && mpgData?.city && mpgData?.highway && !showManual) {
        const cityM = effectiveMiles * cityRatio
        const hwyM  = effectiveMiles * (1 - cityRatio)
        gallons = cityM / mpgData.city + hwyM / mpgData.highway
        mpg     = effectiveMiles / gallons
      } else {
        mpg = activeMpg()
        if (!mpg) return null
        gallons = effectiveMiles / mpg
      }
      gasCost = gallons * gp
    }

    const tollAmount = (positive(tolls) ?? 0) * (roundTrip ? 2 : 1)
    const totalCost  = gasCost + tollAmount

    const split = computeSplit({ totalCost, passengers, splitMode, customShares })

    return {
      gallons, gasCost, tollAmount, totalCost, perPerson: split.perPerson,
      passengers, splitMode, miles: effectiveMiles, gp: effectiveGp,
      efficiency: mpg,                              // exact, for the share link
      mpg: isEV ? shownEV(mpg) : shownEconomy(mpg),  // in the page's units, for display
      cityRatio, roundTrip, isEV,
      ...(splitMode === 'custom' && passengers > 0 ? {
        customAmounts: split.customAmounts, driverPct: split.driverPct,
        driverAmount: split.driverAmount, totalSharePct: split.totalSharePct,
      } : {}),
    }
  })()

  // Over 100% the passengers would pay more than the trip cost, so paying,
  // sharing and requesting wait until the shares are fixed.
  const sharesOver = liveResult?.totalSharePct > 100.005
  const canSend    = liveResult !== null && !sharesOver

  // What the person viewing the page owes; null until they say which passenger
  // they are in a custom split.
  const viewerAmount = !canSend ? null
    : liveResult.customAmounts?.length > 1 ? (liveResult.customAmounts[viewerShareIdx] ?? null)
    : liveResult.customAmounts?.[0] ?? liveResult.perPerson
  // Older links lack an MPG. Those keep the plain page, so the card can't pop in
  // at the top while someone is typing one.
  const showSharedCard = isSharedLink && link.efficiency !== '' && canSend && liveResult.passengers > 0

  // On phones the amount is far below the inputs, so a slim bar shows it
  // whenever the real one is off screen.
  const [amountEl,       setAmountEl]       = useState(null)
  const [amountOnScreen, setAmountOnScreen] = useState(true)
  useEffect(() => {
    if (!amountEl) return
    const observer = new IntersectionObserver(([entry]) => setAmountOnScreen(entry.isIntersecting))
    observer.observe(amountEl)
    return () => observer.disconnect()
  }, [amountEl])

  // Trip title shown above the road scene, e.g. "Orlando to Atlanta".
  // Uses the first comma part of each address ("Orlando, FL, USA" → "Orlando").
  const placeName = s => s.split(',')[0].trim()
  const tripHeadline = placeName(tripFrom) && placeName(tripTo)
    ? { from: placeName(tripFrom), to: placeName(tripTo) }
    : null

  const tripSummary = (() => {
    if (!liveResult) return 'Enter a route below to see who owes what.'
    const mi = `${Math.round(fromUS('distance', liveResult.miles, units))} ${unit.distanceName}`
    const n = liveResult.passengers
    if (n === 0) return `${mi} · solo trip · ${show(liveResult.totalCost)}`
    if (liveResult.splitMode === 'custom') return `${mi} · ${n + 1} people · ${show(liveResult.totalCost)} total`
    if (liveResult.splitMode === 'cover') return `${mi} · ${n} passenger${n > 1 ? 's' : ''} · ${show(liveResult.perPerson)} each`
    return `${mi} · ${n + 1} people · ${show(liveResult.perPerson)} each`
  })()

  // The passenger's share in their own currency, from the driver's dollar rate
  // when the link has one, so only the last step uses today's rates.
  const approxShare = (() => {
    if (!wantsApprox || viewerAmount === null) return null
    const [amount, from] = tripRate?.toUSD ? [viewerAmount * tripRate.toUSD, 'USD'] : [viewerAmount * toShown, shownIn]
    const start = rateOptions(rates, from, visitorCurrency).start
    const rate = pairRate(rates, from, visitorCurrency, start)
    return rate && {
      text: `${formatMoney(amount * rate, visitorCurrency)} in your currency`,
      sources: start === 'street' ? rateDetails(rates, from, visitorCurrency, start).sources : [],
    }
  })()

  // "1 USD = 1,484 NGN, street rate, Dec 29", from the rate inside a shared link
  const linkRateLine = (() => {
    const perLocal = shownIn !== currency ? toShown : currency !== 'USD' ? tripRate?.toUSD : null
    if (!isSharedLink || !perLocal || !kind) return null
    const target = shownIn !== currency ? shownIn : 'USD'
    const [base, quote, rate] = perLocal < 1 ? [target, currency, 1 / perLocal] : [currency, target, perLocal]
    const today = !usesLinkRate && rateDetails(rates, currency, rateTarget, kind)
    const date = usesLinkRate ? link.rate.date : today.date
    return {
      text: `Converted at 1 ${base} = ${formatRate(rate)} ${quote}, ${KIND_NAMES[kind]}${date ? `, ${formatDay(date)}` : ''}.`,
      sources: kind !== 'street' ? [] : usesLinkRate ? link.rate.sources : today.sources,
    }
  })()

  // Why an expired link's amount isn't the one the driver saw
  const linkRateNotes = !linkExpired || ratesStatus === 'loading' ? []
    : kind === null ? ['The driver’s rate has expired, and today’s rates aren’t available right now, so this shows the amount in local money.']
    : ['The driver’s rate has expired, so this uses today’s rate.',
       ...(kind === 'official' ? [`There’s no fresh street rate for ${currencyName(currency)} right now, so this is the official one.`] : [])]

  return (
    <div className="app">

      {/* ── HEADER ─────────────────────────────────────────────────────────── */}
      <header className="app-header">
        <div className="header-inner">
          <div>
            <div className="brand">
              <SRoadLogo size={36} className="brand-mark" />
              <h1>Split Tank</h1>
            </div>
            {/* A shared trip stays in the currency and units the driver used */}
            {!isSharedLink && (
              <UnitsMenu
                currency={currency}
                totals={totals}
                units={units}
                onTotals={code => updatePrefs({ ...prefs, totals: code })}
                onCurrency={code => updatePrefs({ ...prefs, currencies: { ...prefs.currencies, [country]: code } })}
                onUnits={key => updatePrefs({ ...prefs, units: key })}
              />
            )}
            <p>Figure out what everyone owes</p>
          </div>
        </div>
      </header>

      {/* ── TRIP TITLE ─────────────────────────────────────────────────────── */}
      <section className="trip-hero">
        <div className="trip-hero-inner">
          <div className="trip-hero-heading">
            <span className="trip-hero-kicker">{tripHeadline ? 'This trip' : 'Road trip?'}</span>
            <h2 className="trip-hero-title">
              {tripHeadline
                ? <>{tripHeadline.from} <em>to</em> {tripHeadline.to}</>
                : <>Split the gas, <em>fairly</em></>}
            </h2>
          </div>
          <p className="trip-hero-sub" role="status">{tripSummary}</p>
        </div>
      </section>

      {showSharedCard && (
        <SharedTripCard
          length={`${tripLength(Math.round(fromUS('distance', liveResult.miles, units)), units)}${liveResult.roundTrip ? ' round' : ''}`}
          total={showBoth(liveResult.totalCost)}
          amounts={liveResult.customAmounts?.map(show)}
          amount={viewerAmount === null ? null : show(viewerAmount)}
          dollars={viewerAmount !== null && canPayDollars ? viewerAmount * toDollars : null}
          approx={approxShare}
          rateLine={linkRateLine}
          rateNotes={linkRateNotes}
          passenger={viewerShareIdx}
          onPassengerChange={setViewerShareIdx}
          venmo={venmo}
          cashApp={cashApp}
        />
      )}

      {/* Decorative road scene banner — switches to a night drive 7pm–6am */}
      <RoadHero night={isNight} />

      <main className="app-main" id="trip">
       {/* Steps 1–3 (inputs). Step markers and the connecting route line are
           drawn in CSS (counters on .card), so the sections stay plain. */}
       <div className="step-col">

        {/* ── TRIP DETAILS ──────────────────────────────────────────────────── */}
        <section className="card">
          <div className="section-header">
            <h2 className="section-title">Trip Details</h2>
            <label className="round-trip-toggle">
              <input
                type="checkbox"
                checked={roundTrip}
                onChange={e => setRoundTrip(e.target.checked)}
              />
              Round trip
            </label>
          </div>

          {/* Fuel type toggle — Gas vs Electric */}
          <div className="fuel-toggle-row">
            <button
              type="button"
              aria-pressed={!isEV}
              className={`fuel-toggle-btn${!isEV ? ' active' : ''}`}
              onClick={() => setIsEV(false)}
            >
              {Fuel}
            </button>
            <button
              type="button"
              aria-pressed={isEV}
              className={`fuel-toggle-btn${isEV ? ' active' : ''}`}
              onClick={() => setIsEV(true)}
            >
              Electric
            </button>
          </div>

          {/* Route calculator — primary input, always shown */}
          <div className="field">
            <span className="field-label">From / To</span>
            <form className="route-fields" onSubmit={e => { e.preventDefault(); if (!routeLoading) fetchRoute() }}>
                <label htmlFor="trip-from" className="sr-only">From</label>
                <PlaceAutocomplete
                  id="trip-from"
                  value={tripFrom}
                  onChange={v => { setTripFrom(v); clearRoute() }}
                  onSelect={setFromCoords}
                  placeholder="From — city, address, or place name"
                />
                <label htmlFor="trip-to" className="sr-only">To</label>
                <PlaceAutocomplete
                  id="trip-to"
                  value={tripTo}
                  onChange={v => { setTripTo(v); clearRoute() }}
                  onSelect={setToCoords}
                  placeholder="To — city, address, or place name"
                />
                <button
                  type="submit"
                  className="route-btn"
                  disabled={routeLoading || !tripFrom.trim() || !tripTo.trim()}
                >
                  {routeLoading ? 'Calculating…' : `Get Route & ${unit.distanceShort === 'mi' ? 'Miles' : 'Distance'}`}
                </button>
                {routeError && <p className="route-error" role="alert">{routeError}</p>}
                {cityRatio !== null && (
                  <p className="route-split">
                    {Math.round((1 - cityRatio) * 100)}% highway · {Math.round(cityRatio * 100)}% city
                    {mpgData?.city && mpgData?.highway && !showManual && ' — using split MPG for accuracy'}
                  </p>
                )}

                {/* Multi-state breakdown — shown once detectRouteStates finishes */}
                {detectingStates && (
                  <p className="route-states-loading" role="status">Detecting states along route…</p>
                )}
                {segments.length > 1 && (() => {
                  // Pit-stop recommendations: fill up when range won't cover the next
                  // segment, or when the next state's price is >5% more expensive.
                  const mpg  = activeMpg()
                  const manualTank = entryInUS('volume', tankSize)
                  const tank = manualTank ?? estimateTankSize(mpgData?.vclass) ?? null
                  const tankIsEstimate = manualTank === null && tank != null
                  const range = (mpg && tank) ? mpg * tank : null
                  const pitStopIdx = new Set()
                  if (range) {
                    let milesSinceFill = 0
                    for (let i = 0; i < segments.length - 1; i++) {
                      milesSinceFill += segments[i].miles
                      const remaining  = range - milesSinceFill
                      const nextMiles  = segments[i + 1].miles
                      const cantMakeIt = remaining < nextMiles + 30
                      const nextPricier = segments[i + 1]?.gasPrice && segments[i]?.gasPrice &&
                                          segments[i + 1].gasPrice > segments[i].gasPrice * 1.05
                      if (cantMakeIt || nextPricier) {
                        pitStopIdx.add(i)
                        milesSinceFill = 0
                      }
                    }
                  }

                  const weightedAvg = averagePrice(segments)

                  return (
                    <div className="route-states">
                      <div className="route-states-header">
                        <span>Route passes through {segments.length} states</span>
                        <span>Weighted avg {pumpPrice(weightedAvg)}</span>
                      </div>
                      {tankIsEstimate && range && (
                        <p className="route-states-note">
                          Refuel tips based on ~{Math.round(fromUS('volume', tank, units))} {unit.volumeName} estimated tank — enter your actual tank size below for accuracy.
                        </p>
                      )}
                      {segments.map((seg, i) => (
                        <div className="route-state-row" key={i}>
                          <span className="route-state-name">{seg.state}</span>
                          <span className="route-state-miles">{Math.round(fromUS('distance', seg.miles, units))} {unit.distanceShort}</span>
                          <span className="route-state-price">
                            {seg.gasPrice ? pumpPrice(seg.gasPrice) : '—'}
                          </span>
                          {pitStopIdx.has(i) && (
                            <span className="pit-stop-tag">Fill up here</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </form>
          </div>

          {/* Distance driven: a chip for the route's distance, otherwise a box to type in */}
          {routeMiles && !editingMiles ? (
            <div className="field">
              <div className="miles-auto-row">
                <span className="miles-auto-value">{entryText('distance', routeMiles, units)} {unit.distanceName}</span>
                <button type="button" className="toggle-link" onClick={() => setEditingMiles(true)}>
                  edit
                </button>
              </div>
            </div>
          ) : (
            <div className="field">
              <div className="label-row">
                <label htmlFor="miles">{unit.distanceShort === 'mi' ? 'Miles driven' : 'Distance driven (km)'}</label>
                {routeMiles && (
                  <button type="button" className="toggle-link" onClick={() => { setMiles(routeMiles); setEditingMiles(false) }}>
                    use route distance
                  </button>
                )}
              </div>
              <NumberInput
                id="miles"
                placeholder="e.g. 150"
                value={entryText('distance', miles, units)}
                onChange={e => setMiles(typed(e.target.value))}
              />
            </div>
          )}

          {/* Location detection */}
          <div className="field">
            <span className="field-label">Where you’ll buy {fuel}</span>

            {/* The state (or country, outside the US) in use, however it was set */}
            {(state || country !== 'US') && !showManualState ? (
              <div className="location-chip">
                <span className="location-chip-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg></span>
                <span className="location-chip-text">
                  {[
                    ...(detectedLocation?.state === state && detectedLocation.country === country
                      ? [detectedLocation.city, detectedLocation.county] : []),
                    country === 'US' ? state : countryName(country),
                  ].filter(Boolean).join(' · ')}
                </span>
                <button
                  type="button"
                  className="location-chip-change"
                  onClick={() => setShowManualState(true)}
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="use-location-btn"
                  onClick={detectLocation}
                  disabled={detectingLocation || detectingAddressLoc}
                >
                  {detectingLocation
                    ? <><span className="location-spinner" /> Detecting your location…</>
                    : <><span className="location-pin-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg></span> Use My Location</>
                  }
                </button>

                {tripFrom.trim() && (
                  <button
                    type="button"
                    className="use-address-loc-btn"
                    onClick={detectLocationFromAddress}
                    disabled={detectingLocation || detectingAddressLoc}
                  >
                    {detectingAddressLoc
                      ? <><span className="location-spinner" /> Detecting…</>
                      : <>Or use starting address</>
                    }
                  </button>
                )}

                {locationError && (
                  <div className="location-error-block">
                    <p className="location-error" role="alert">{locationError}</p>
                    {locationDenied && (
                      <p className="location-hint">{getLocationHint()}</p>
                    )}
                  </div>
                )}

                {/* Show the menus only if location failed or user chose them */}
                {showManualState ? (
                  <div className="manual-state-row">
                    <select
                      aria-label="Country"
                      value={country}
                      onChange={e => { pickCountry(e.target.value); setShowManualState(e.target.value === 'US') }}
                    >
                      {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                    </select>
                    {country === 'US' ? (
                      <select aria-label="State" value={state} onChange={e => { selectState(e.target.value); setShowManualState(false) }}>
                        <option value="">Select a state…</option>
                        {Object.keys(STATE_GAS_PRICES).sort().map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    ) : (
                      <button type="button" className="enter-manually-link" onClick={() => setShowManualState(false)}>
                        Keep {countryName(country)}
                      </button>
                    )}
                  </div>
                ) : (
                  <button type="button" className="enter-manually-link" onClick={() => setShowManualState(true)}>
                    Choose a state or country instead
                  </button>
                )}
              </>
            )}
          </div>

          {/* Only some states have metro areas with their own EIA price */}
          {!isEV && metrosForState(state).length > 0 && (
            <div className="field county-field">
              <label htmlFor="metro">Metro area</label>
              <select id="metro" value={metro} onChange={e => setMetro(e.target.value)}>
                <option value="">State average</option>
                {metrosForState(state).map(m => <option key={m.code} value={m.code}>{m.label}</option>)}
              </select>
            </div>
          )}

          {/* Gas price / electricity rate — switches label and behaviour in EV mode */}
          {isEV ? (
            <div className="field">
              <label htmlFor="elec-rate">Electricity rate ({symbol}/kWh)</label>
              <NumberInput
                id="elec-rate"
                placeholder={usPrices ? 'e.g. 0.16' : 'See your electricity bill'}
                value={electricityRate}
                onChange={e => setTypedRate(typed(e.target.value))}
              />
              {usPrices && (
                <p className="county-note">National avg ~$0.16/kWh · check your utility bill for your exact rate</p>
              )}
            </div>
          ) : (
            <div className="field">
              <label htmlFor="gas-price">
                {Fuel} price ({symbol}/{unit.volumeName})
                {/* Badge: route weighted avg (multi-state), live EIA/AAA, or state avg */}
                {onRouteGas ? (
                  <span className="badge badge-route">Route weighted avg</span>
                ) : usPrices && state && manualGas === null ? (
                  <span className="badge">
                    {livePriceDate
                      ? `${livePriceSource === 'AAA' ? 'AAA' : 'EIA'} · ${livePriceDate}${livePriceLabel ? ` · ${livePriceLabel}` : ''}`
                      : 'State avg'}
                  </span>
                ) : null}
              </label>

              <div className="gas-price-row">
                <NumberInput
                  id="gas-price"
                  placeholder={usPrices && units === 'us' ? 'e.g. 3.45' : 'Price at the pump'}
                  value={gasPrice}
                  onChange={e => setTypedGas(typed(e.target.value))}
                />
                {usPrices && manualGas !== null && (routeGas !== null || state) && (
                  <button type="button" className="reset-btn" onClick={() => setTypedGas(null)}>
                    {routeGas !== null ? 'Use route avg' : 'Reset to avg'}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* ── THE CAR ───────────────────────────────────────────────────────── */}
        <section className="card">
          <h2 className="section-title">{isEV ? 'The Vehicle (Efficiency)' : 'The Car (Mileage)'}</h2>

          {/* Vehicle lookup — always shown for both EV and gas modes.
              Selecting an EV trim auto-switches to EV mode and fills mi/kWh from EPA data. */}
          <>
              {isEV && !mpgData?.isEV && (
                <p className="county-note" style={{marginBottom: 8}}>
                  Select your EV below to auto-fill efficiency from EPA data, or enter {unit.evName} manually.
                </p>
              )}
              <div className="car-grid">
                <div className="field">
                  <label htmlFor="car-year">Year</label>
                  <Combobox
                    id="car-year"
                    options={years.map(String)}
                    value={year}
                    onChange={setYear}
                    placeholder="e.g. 2022"
                  />
                </div>

                <div className="field">
                  <label htmlFor="car-make">Make</label>
                  <Combobox
                    id="car-make"
                    options={makes}
                    value={make}
                    onChange={setMake}
                    placeholder={loadingMakes ? 'Loading…' : year ? 'e.g. Tesla' : 'Enter year first'}
                    disabled={!year || loadingMakes}
                  />
                </div>

                <div className="field">
                  <label htmlFor="car-model">Model</label>
                  <Combobox
                    id="car-model"
                    options={models}
                    value={model}
                    onChange={setModel}
                    placeholder={loadingModels ? 'Loading…' : make ? 'e.g. Model 3' : 'Enter make first'}
                    disabled={!make || loadingModels}
                  />
                </div>
              </div>

              {/* Trim picker — only shown when model has multiple trims */}
              {options.length > 1 && (
                <div className="field">
                  <label htmlFor="car-trim">Trim / Engine</label>
                  <Combobox
                    id="car-trim"
                    options={options.map((_, i) => trimLabel(options, i))}
                    value={optionText}
                    onChange={text => {
                      setOptionText(text)
                      const i = options.findIndex((_, n) => trimLabel(options, n) === text)
                      setOptionId(i === -1 ? '' : options[i].value)
                      if (i === -1) setMpgData(null)
                    }}
                    placeholder="Type or select trim…"
                  />
                </div>
              )}
            </>

          {loadingMpg && <p className="loading-text" role="status">Loading vehicle data…</p>}
          {carError && !loadingMpg && <p className="car-error" role="alert">{carError}</p>}

          {/* EV mode: EPA badges + mi/kWh input */}
          {isEV ? (
            <>
              {mpgData?.isEV && (
                <div className="ev-specs-row">
                  {mpgData.epaRange && (
                    <span className="ev-spec-badge">
                      EPA range: {Math.round(fromUS('distance', mpgData.epaRange, units))} {unit.distanceShort}
                    </span>
                  )}
                  {mpgData.combMiPerKwh && (
                    <span className="ev-spec-badge">
                      {shownEV(mpgData.combMiPerKwh)} {unit.evName} combined
                    </span>
                  )}
                  {mpgData.cityMiPerKwh && (
                    <span className="ev-spec-badge">
                      {shownEV(mpgData.cityMiPerKwh)} {unit.evName} city
                    </span>
                  )}
                  {mpgData.highwayMiPerKwh && (
                    <span className="ev-spec-badge">
                      {shownEV(mpgData.highwayMiPerKwh)} {unit.evName} hwy
                    </span>
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor="ev-eff">Efficiency ({unit.evName})
                  {mpgData?.isEV && milesPerKwh?.text && <span className="badge">EPA data</span>}
                </label>
                <div className="manual-mpg-row">
                  <NumberInput
                    id="ev-eff"
                    placeholder={`e.g. ${fromUS('ev', 4, units).toFixed(1)}`}
                    value={entryText('ev', milesPerKwh, units)}
                    onChange={e => setMilesPerKwh(typed(e.target.value))}
                  />
                  <span>{unit.evName}</span>
                </div>
                {!mpgData?.isEV && (
                  <p className="county-note" style={{marginTop: 6}}>Typical: {unit.evTypical} {unit.evName} · find it on your car's dashboard or EPA spec sheet</p>
                )}
              </div>
            </>
          ) : (
            <>
              {/* MPG display with city/combined/highway tabs */}
              {mpgData && !loadingMpg && !showManual && (
                <div className="mpg-display">
                  <div className="mpg-tabs">
                    {['city', 'combined', 'highway'].map(t => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={mpgType === t}
                        className={`mpg-tab${mpgType === t ? ' active' : ''}`}
                        onClick={() => setMpgType(t)}
                      >
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className="mpg-value">
                    <span className="mpg-number">{mpgData[mpgType] ? shownEconomy(mpgData[mpgType]) : '--'}</span>
                    <span className="mpg-label">{economyLabel}</span>
                  </div>
                </div>
              )}

              {/* Manual MPG entry */}
              <div className="manual-mpg-toggle">
                {!showManual ? (
                  <button onClick={() => setShowManual(true)}>
                    Enter {economyLabel} manually instead
                  </button>
                ) : (
                  <>
                    <div className="manual-mpg-row">
                      <NumberInput
                        aria-label={economyLabel}
                        placeholder={`e.g. ${shownEconomy(28)}`}
                        value={entryText('economy', manualMpg, units)}
                        onChange={e => setManualMpg(typed(e.target.value))}
                      />
                      <span>{economyLabel}</span>
                    </div>
                    {mpgData && (
                      <button onClick={() => { setShowManual(false); setManualMpg(null) }}>
                        Use vehicle lookup instead
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {/* Tank size — shown in car section for all gas trips so users can enter it
              alongside their MPG. Used for refuel tips on multi-state routes. */}
          {!isEV && (
            <div className="field">
              <label htmlFor="tank">
                Tank size ({unit.volumeName})
                <span className="badge badge-optional">optional</span>
              </label>
              <NumberInput
                id="tank"
                placeholder="Check fuel filler door or owner's manual"
                value={entryText('volume', tankSize, units)}
                onChange={e => setTankSize(typed(e.target.value))}
              />
              {segments.length > 1 && tankSize?.text && (
                <p className="county-note">Used to recommend the best states to fill up in.</p>
              )}
              {segments.length > 1 && !tankSize?.text && (
                <p className="county-note">Enter to get refuel tips for your multi-state route.</p>
              )}
            </div>
          )}
        </section>

        {/* ── TOLLS ────────────────────────────────────────────────────────── */}
        <section className="card">
          <h2 className="section-title">Tolls</h2>
          <p className="payment-info-hint">
            {!usPrices
              ? 'Enter any tolls you paid on this trip.'
              : tollStatus === 'loading'
              ? 'Estimating tolls on your route…'
              : tollStatus === 'failed'
              ? 'Couldn’t estimate tolls for this route. Enter them if you paid any.'
              : tollsEstimated
              ? tolls === '0'
                ? 'No tolls detected on this route — edit if you know otherwise.'
                : 'Auto-estimated from your route — edit if you know the exact amount.'
              : 'Tolls are auto-filled when you look up a route above.'}
          </p>
          {/* The vehicle type only changes the US estimate */}
          {usPrices && <div className="fuel-toggle-row">
            {[
              { value: '2AxlesAuto', label: 'Car / SUV' },
              { value: '3Axles',     label: 'Truck / Van' },
              { value: '5Axles',     label: 'Semi / 18-wheeler' },
            ].map(opt => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={tollVehicleType === opt.value}
                className={`fuel-toggle-btn${tollVehicleType === opt.value ? ' active' : ''}`}
                onClick={() => setTollVehicleType(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>}

          <div className="field">
            <div className="label-row">
              <label htmlFor="tolls">Total tolls ({symbol})</label>
              {tollsEstimated && <span className="badge">estimated</span>}
              {manualTolls !== null && estimatedTolls !== null && (
                <button type="button" className="toggle-link" onClick={() => setTypedTolls(null)}>
                  use estimate
                </button>
              )}
            </div>
            <NumberInput
              id="tolls"
              placeholder={usPrices ? 'e.g. 8.50' : ''}
              value={tolls}
              onChange={e => setTypedTolls(typed(e.target.value))}
            />
          </div>
        </section>

       </div>

       {/* Steps 4–5 (result + payment). Sits beside steps 1–3 on wide screens. */}
       <div className="step-col">

        {/* ── THE TOTAL ─────────────────────────────────────────────────────── */}
        <section className="card result-card">
          <h2 className="section-title">The Total</h2>

          <div className="field">
            <span className="field-label">Passengers (not counting the driver)</span>
            <div className="counter-row">
              <button
                type="button"
                aria-label="Remove passenger"
                className="counter-btn"
                onClick={() => setPassengers(p => Math.max(0, p - 1))}
                disabled={passengers <= 0}
              >
                −
              </button>
              <span className="counter-val" aria-live="polite">{passengers}</span>
              <button
                type="button"
                aria-label="Add passenger"
                className="counter-btn"
                onClick={() => setPassengers(p => Math.min(MAX_PASSENGERS, p + 1))}
                disabled={passengers >= MAX_PASSENGERS}
              >
                +
              </button>
            </div>
            {passengers === 0 && (
              <p className="county-note">Solo trip — no one to split with, this is just your cost.</p>
            )}
          </div>

          {/* Split mode only makes sense with at least one passenger to split with */}
          {passengers > 0 && (
            <div className="field">
              <span className="field-label" id="split-label">How should {fuel} be split?</span>
              <div className="split-options" role="radiogroup" aria-labelledby="split-label">
                <label className={`split-option${splitMode === 'even' ? ' selected' : ''}`}>
                  <input
                    type="radio"
                    name="split"
                    checked={splitMode === 'even'}
                    onChange={() => setSplitMode('even')}
                  />
                  <div className="split-option-text">
                    <strong>Split evenly</strong>
                    <p>Everyone including the driver pays an equal share</p>
                  </div>
                </label>
                <label className={`split-option${splitMode === 'cover' ? ' selected' : ''}`}>
                  <input
                    type="radio"
                    name="split"
                    checked={splitMode === 'cover'}
                    onChange={() => setSplitMode('cover')}
                  />
                  <div className="split-option-text">
                    <strong>Passengers cover the driver</strong>
                    <p>Passengers split the full {fuel} cost between themselves</p>
                  </div>
                </label>
                <label className={`split-option${splitMode === 'custom' ? ' selected' : ''}`}>
                  <input
                    type="radio"
                    name="split"
                    checked={splitMode === 'custom'}
                    onChange={() => setSplitMode('custom')}
                  />
                  <div className="split-option-text">
                    <strong>Custom percentages</strong>
                    <p>Each passenger pays a different share — set the % below</p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* Custom share percentage inputs — shown only in custom mode */}
          {passengers > 0 && splitMode === 'custom' && (
            <div className="custom-shares-section">
              {Array.from({ length: passengers }).map((_, i) => (
                <div key={i} className="custom-share-row">
                  <span className="custom-share-label">Passenger {i + 1}</span>
                  <div className="custom-share-input-row">
                    <NumberInput
                      max="100"
                      aria-label={`Passenger ${i + 1} share, percent`}
                      value={customShares[i] ?? ''}
                      onChange={e => {
                        const updated = [...customShares]
                        updated[i] = e.target.value
                        setCustomShares(updated)
                        setSharesEdited(true)
                      }}
                    />
                    <span>%</span>
                  </div>
                  {liveResult?.customAmounts && (
                    <span className="custom-share-amount">
                      {show(liveResult.customAmounts[i] ?? 0)}
                    </span>
                  )}
                </div>
              ))}
              {(() => {
                const total = customShares.slice(0, passengers).reduce((a, b) => a + (parseFloat(b) || 0), 0)
                const driver = Math.max(0, 100 - total).toFixed(1)
                return (
                  <p className="custom-shares-summary">
                    Passengers: {total.toFixed(1)}% · Driver pays: {driver}%
                    {sharesOver && (
                      <span className="custom-shares-warning" role="alert"> — that’s over 100%. Lower a share to send or share this.</span>
                    )}
                  </p>
                )
              })()}
            </div>
          )}

          {/* Show results if all inputs are filled, otherwise show placeholder */}
          {liveResult ? (
            <>
              <div className="result-stats">
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'kWh used' : `${Fuel} used`}</span>
                  <span className="stat-value">{liveResult.isEV ? `${liveResult.gallons.toFixed(2)} kWh` : `${fromUS('volume', liveResult.gallons, units).toFixed(2)} ${unit.volumeName}`}</span>
                </div>
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'Elec. cost' : liveResult.tollAmount > 0 ? `${Fuel} cost` : `Total ${fuel} cost`}</span>
                  <span className="stat-value">{money(liveResult.gasCost)}</span>
                </div>
                {liveResult.tollAmount > 0 && (
                  <div className="stat">
                    <span className="stat-label">Tolls</span>
                    <span className="stat-value">{money(liveResult.tollAmount)}</span>
                  </div>
                )}
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'Efficiency' : economyLabel === 'MPG' ? 'MPG used' : 'Fuel economy'}</span>
                  <span className="stat-value">{liveResult.mpg} {liveResult.isEV ? unit.evName : unit.economyName}</span>
                </div>
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'Rate/kWh' : `Price/${unit.volumeName}`}</span>
                  <span className="stat-value">{liveResult.isEV ? money(liveResult.gp) : formatUnitPrice(fromUS('price', liveResult.gp, units), currency, unit.volumeName)}</span>
                </div>
              </div>

              {/* Custom split breakdown — shown instead of the single big number */}
              {liveResult.splitMode === 'custom' && liveResult.customAmounts ? (
                <div className="custom-split-result" ref={setAmountEl}>
                  {liveResult.customAmounts.map((amt, i) => (
                    <div key={i} className="custom-split-result-row">
                      <span>Passenger {i + 1} ({customShares[i]}%)</span>
                      <span className="custom-split-result-amount">{show(amt)}</span>
                    </div>
                  ))}
                  {liveResult.driverPct > 0.05 && (
                    <div className="custom-split-result-row custom-split-result-driver">
                      <span>Driver ({liveResult.driverPct.toFixed(1)}%)</span>
                      <span className="custom-split-result-amount">{show(liveResult.driverAmount)}</span>
                    </div>
                  )}
                  <div className="custom-split-result-total">
                    Total: {showBoth(liveResult.totalCost)}
                  </div>
                </div>
              ) : (
                /* Big per-person number — the main result */
                <div className="per-person-box" ref={setAmountEl}>
                  <span className="per-person-label">
                    {liveResult.passengers === 0 ? 'Your trip cost' : 'Each passenger owes'}
                  </span>
                  <span className="per-person-amount">{show(liveResult.perPerson)}</span>
                  <p className="per-person-note">
                    {liveResult.passengers === 0
                      ? 'Solo trip — no one to split with'
                      : liveResult.splitMode === 'even'
                      ? `${liveResult.passengers + 1} people splitting evenly`
                      : `${liveResult.passengers} passenger${liveResult.passengers > 1 ? 's' : ''} covering the driver`
                    }
                    {shownIn !== currency && ` · ${money(liveResult.perPerson)} in local money`}
                  </p>
                </div>
              )}

              {/* Asks, explains or lets the driver change the rate behind the totals */}
              {!isSharedLink && totals !== currency && (
                <RatePicker rates={rates} status={ratesStatus} from={currency} to={rateTarget} choice={choice} onChoice={chooseRate} />
              )}

              {tollStatus === 'loading' && manualTolls === null && (
                <p className="county-note" role="status">Estimating tolls… this total may go up.</p>
              )}

              <div className="result-actions">
                {navigator.share && (
                  <button className="share-btn" onClick={shareResult} disabled={!canSend}>
                    Share
                  </button>
                )}
                <button className={`copy-link-btn${copyStatus === 'copied' ? ' copied' : ''}`} onClick={copyLink} disabled={!canSend} aria-live="polite">
                  {copyStatus === 'copied' ? '✓ Link copied' : 'Copy link'}
                </button>
              </div>
              {copyStatus === 'failed' && (
                <div className="field copy-fallback" role="alert">
                  <label htmlFor="share-url">Your browser blocked copying. Copy this link yourself:</label>
                  <input id="share-url" type="text" readOnly value={buildShareURL()} onFocus={e => e.target.select()} />
                </div>
              )}
            </>
          ) : (
            <p className="total-placeholder">
              Fill in trip details and car info above to see the total.
            </p>
          )}
        </section>

        {/* ── PAYMENT INFO ─────────────────────────────────────────────────── */}
        <section className="card">
          <h2 className="section-title">Driver payment info</h2>
          {currency !== 'USD' && (
            <p className="payment-info-hint">
              These apps only send US dollars. Add a handle and your passengers’ shares
              will be turned into dollars for them.
            </p>
          )}
          <p className="payment-info-hint">
            Optional — fill in the driver's handles so passengers get a direct pay link.
            Shared links include Venmo and Cash App only. Zelle and Apple Pay contacts stay
            out of them, because they’re usually a phone number or email.
          </p>

          <div className="payment-handles">
            <div className="field">
              <label htmlFor="venmo">Venmo username</label>
              <div className="handle-input-row">
                <span className="handle-prefix venmo-prefix" aria-hidden="true">@</span>
                <input
                  id="venmo"
                  type="text"
                  placeholder="username"
                  value={venmoInput}
                  onChange={e => setVenmoInput(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="cashapp">Cash App $cashtag</label>
              <div className="handle-input-row">
                <span className="handle-prefix cashapp-prefix" aria-hidden="true">$</span>
                <input
                  id="cashapp"
                  type="text"
                  placeholder="cashtag"
                  value={cashAppInput}
                  onChange={e => setCashAppInput(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="zelle">Zelle</label>
              <input
                  id="zelle"
                  type="text"
                  placeholder="phone or email"
                  value={zelleInput}
                  onChange={e => setZelleInput(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
            </div>
            <div className="field">
              <label htmlFor="applepay">Apple Pay</label>
              <input
                  id="applepay"
                  type="tel"
                  placeholder="phone number"
                  value={appleInput}
                  onChange={e => setAppleInput(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
            </div>
          </div>

          {!isSharedLink && currency !== 'USD' && appHandles && (<>
            {totals === currency && (
              <RatePicker rates={rates} status={ratesStatus} from={currency} to="USD" choice={choice} onChoice={chooseRate} />
            )}
            {!canPayDollars && ratesStatus !== 'loading' && (
              <p className="payment-info-hint">Choose an exchange rate to turn on the pay buttons.</p>
            )}
          </>)}

          {!isSharedLink && (
            <div className="remember-row">
              {remembering ? (
                <>
                  <span>Your car and payment info are saved on this device only.</span>
                  <button type="button" className="toggle-link" onClick={() => { forgetRemembered(); setRemembering(false) }}>
                    Forget
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="toggle-link"
                  onClick={() => {
                    const saved = saveRemembered(rememberedInfo())
                    setRemembering(saved)
                    setSaveFailed(!saved)
                  }}
                >
                  Remember my car and payment info on this device
                </button>
              )}
              {saveFailed && <span role="alert">Your browser blocked saving. Check its privacy settings.</span>}
            </div>
          )}

          {/* Send your share — appears once the calculator has a result.
              In custom-split mode, passengers owe different amounts, so the
              viewer picks which passenger row is theirs before we show a total. */}
          {canSend ? canPayDollars && (currency === 'USD' || appHandles) && (
            <>
              {liveResult.customAmounts?.length > 1 && (
                <PassengerPicker amounts={liveResult.customAmounts.map(show)} value={viewerShareIdx} onChange={setViewerShareIdx} />
              )}
              {viewerAmount !== null && <PaymentButtons
                amount={viewerAmount * toDollars}
                venmoHandle={venmo}
                cashAppHandle={cashApp}
                zelleContact={zelle}
                appleContact={apple}
              />}
            </>
          ) : (
            <p className="payment-pending-hint">
              {sharesOver
                ? 'Passenger shares add up to more than 100%. Lower one to unlock payments.'
                : 'Fill in the trip details above to unlock the send button.'}
            </p>
          )}

          {/* ── REQUEST FROM PASSENGERS ──────────────────────────────────── */}
          {canSend && liveResult.passengers > 0 && (
            <div className="request-section">
              <h3 className="payment-heading">Request from passengers</h3>
              <p className="payment-info-hint" style={{ marginBottom: 10 }}>
                Enter each passenger's phone number or email. Your messages or
                email app opens with the amount and payment details filled in, ready to send.
              </p>
              {/* One row per passenger, so row i always requests passenger i's amount */}
              {Array.from({ length: liveResult.passengers }, (_, i) => {
                const contact = passengerContacts[i] ?? ''
                const wasOpened = openedRequests.has(i)
                const rowAmount = liveResult.customAmounts?.[i] ?? liveResult.perPerson
                return (
                  <div className="request-row" key={i}>
                    <span className="request-row-amount">
                      {liveResult.passengers > 1 && `Passenger ${i + 1} · `}{show(rowAmount)}
                    </span>
                    <input
                      type="text"
                      aria-label={`Passenger ${i + 1} phone number or email`}
                      placeholder="Phone number or email"
                      value={contact}
                      onChange={e => {
                        const value = e.target.value
                        setPassengerContacts(prev => { const n = [...prev]; n[i] = value; return n })
                        setOpenedRequests(prev => { const n = new Set(prev); n.delete(i); return n })
                      }}
                      className="request-phone-input"
                    />
                    <button
                      type="button"
                      className={`request-send-btn${wasOpened ? ' sent' : ''}`}
                      disabled={!contact.trim()}
                      onClick={() => {
                        sendPaymentRequest(contact.trim(), liveResult, i)
                        setOpenedRequests(prev => new Set(prev).add(i))
                      }}
                    >
                      {wasOpened ? 'Opened ✓' : isEmail(contact) ? 'Email' : 'Text'}
                    </button>
                  </div>
                )
              })}

              {/* Fallback: show the handle as plain text so passengers can copy it manually */}
              {canPayDollars && (venmo || cashApp || zelle) && (
                <div className="request-fallback">
                  <p className="request-fallback-label">If the link doesn't open, share your handle directly:</p>
                  {venmo   && <span className="request-fallback-handle">Venmo: @{venmo}</span>}
                  {cashApp && <span className="request-fallback-handle">Cash App: ${cashApp}</span>}
                  {zelle   && <span className="request-fallback-handle">Zelle: {zelle}</span>}
                </div>
              )}
            </div>
          )}

        </section>

        {/* End of the route line — the destination */}
        {liveResult && (
          <p className="route-end">
            {tripHeadline ? `${tripHeadline.to}.` : 'Arrived.'} Everyone’s square.
          </p>
        )}
       </div>
      </main>

      <div className="gas-map-toggle-section">
        <div className="gas-map-toggle-header">
          <button
            className="gas-map-toggle-btn"
            onClick={() => setShowConverter(s => !s)}
            aria-expanded={showConverter}
          >
            <span className="map-cta-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 8h15l-4-4M20 16H5l4 4" />
              </svg>
            </span>
            <span className="map-cta-text">
              <span className="map-cta-title">Currency converter</span>
              <span className="map-cta-sub">Any two currencies · updated every day</span>
            </span>
            <span className="map-cta-action">
              {showConverter ? 'Hide' : 'Open'}
              <span className="gas-map-toggle-icon" aria-hidden="true">{showConverter ? '▴' : '▾'}</span>
            </span>
          </button>
        </div>
        {showConverter && (
          <Suspense fallback={null}>
            <CurrencyConverter home={home ? currencyOf(home) : 'USD'} />
          </Suspense>
        )}
      </div>

      <div className="gas-map-toggle-section">
        <div className="gas-map-toggle-header">
          {/* A full-width card so it's obvious the map can be opened */}
          <button
            className="gas-map-toggle-btn"
            onClick={() => setShowMap(s => !s)}
            aria-expanded={showMap}
          >
            <span className="map-cta-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
                <path d="M9 4v14M15 6v14" />
              </svg>
            </span>
            <span className="map-cta-text">
              <span className="map-cta-title">
                {mapMode === 'electric' ? 'See electricity rates by state' : country === 'US' ? 'See live gas prices by state' : 'See live US gas prices by state'}
              </span>
              <span className="map-cta-sub">
                {showMap
                  ? 'Tap a state to see its price'
                  : mapMode === 'electric' ? 'Interactive map · EIA residential rates' : 'Interactive map · daily AAA averages'}
              </span>
            </span>
            <span className="map-cta-action">
              {showMap ? 'Hide map' : 'Show map'}
              <span className="gas-map-toggle-icon" aria-hidden="true">{showMap ? '▴' : '▾'}</span>
            </span>
          </button>
          {showMap && (
            <div className="map-mode-toggle">
              <button
                type="button"
                aria-pressed={mapMode === 'gas'}
                className={`map-mode-btn${mapMode === 'gas' ? ' active' : ''}`}
                onClick={() => setMapMode('gas')}
              >
                Gas
              </button>
              <button
                type="button"
                aria-pressed={mapMode === 'electric'}
                className={`map-mode-btn${mapMode === 'electric' ? ' active' : ''}`}
                onClick={() => setMapMode('electric')}
              >
                Electric
              </button>
            </div>
          )}
        </div>
        {showMap && (
          <Suspense fallback={null}>
            {mapMode === 'electric'
              ? <ElectricityRateMap selectedState={state} electricityRate={usPrices ? electricityRate : ''} />
              : <GasPriceMap selectedState={state} selectedPrice={usPrices ? entryInUS('price', gasEntry) : null} mapPrices={mapPrices} />
            }
          </Suspense>
        )}
      </div>

      <RoadGallery />

      {liveResult && !amountOnScreen && !showSharedCard && (
        <button type="button" className="owe-bar" onClick={() => amountEl?.scrollIntoView({ block: 'center' })}>
          <span>{liveResult.customAmounts ? 'Trip total' : liveResult.passengers === 0 ? 'Your trip cost' : 'Each passenger owes'}</span>
          <span className="owe-bar-amount">{show(liveResult.customAmounts ? liveResult.totalCost : liveResult.perPerson)}</span>
        </button>
      )}

      <footer className="app-footer">
        {isEV ? 'Electricity rate entered manually.' : usPrices ? 'Gas prices sourced from AAA (daily) with EIA as fallback.' : `${Fuel} price entered manually.`}
      </footer>
    </div>
  )
}
