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
//  api/tollInflation.js → BLS CPI-U year-over-year multiplier (7-day cache)
//                          Applied to data/tollRates.js base rates in estimateTolls()
//  data/tollRates.js    → per-state toll event cost (base year: 2024 calibration)
//  api/counties.js      → Census Bureau county list for the county dropdown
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

import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react'
import { getYears, getMakes, getModels, getOptions, getVehicleMPG, estimateTankSize } from './api/fuelEconomy'
import { STATE_GAS_PRICES } from './data/gasPrices'      // offline fallback prices
import { getTollRate, TOLL_RATE_PER_MILE } from './data/tollRates'
import { fetchTollInflationMultiplier } from './api/tollInflation'  // BLS CPI multiplier
import { fetchStateGasPrice, fetchAllStatePrices, normalizeCounty, METRO_STATES } from './api/gasPrice'
import { fetchCounties } from './api/counties'             // Census Bureau county list
import Combobox from './components/Combobox'               // custom typeahead input (replaces <datalist>)
import PlaceAutocomplete from './components/PlaceAutocomplete'
import { expandAcronym } from './data/acronyms'
import RoadHero from './components/RoadHero'               // decorative SVG banner
import SRoadLogo from './components/SRoadLogo'             // the "S Road" logo mark
import RoadGallery from './components/RoadGallery'         // three illustrated panels
import PaymentButtons from './components/PaymentButtons'   // Venmo/CashApp/Zelle/Apple Pay buttons
import NumberInput from './components/NumberInput'
import { buildSmsUrl } from './utils/sms'
import { isEmail, buildMailtoUrl } from './utils/contact'
import { computeSplit, resizeShares } from './utils/computeSplit'
import { buildShareParams, parseShareParams, MAX_PASSENGERS } from './utils/shareLink'
import { positive } from './utils/number'
import { getStatesAtPoints } from './utils/stateLookup'
import { useNightMode } from './hooks/useNightMode'
import { mostCommonTrimIdx } from './utils/trimPopularity'
// Lazily loaded — pulled in only when the user first opens them
const GasPriceMap        = lazy(() => import('./components/GasPriceMap'))
const ElectricityRateMap = lazy(() => import('./components/ElectricityRateMap'))
import './App.css'

export default function App() {

  // Auto night theme (7pm–6am) — see src/hooks/useNightMode.js
  const isNight = useNightMode()

  // ── Trip state ────────────────────────────────────────────────────────────
  const [miles,         setMiles]         = useState('')    // miles driven (one way)
  const [routeMiles,    setRouteMiles]    = useState('')    // distance from the last route lookup
  const [roundTrip,     setRoundTrip]     = useState(false) // double miles for return trip
  const [state,         setState]         = useState('')    // US state name
  // Three possible gas prices, most specific first: what the user typed, the
  // route's weighted average, the state/metro average. Keeping them apart means
  // dropping one always reveals the right next one.
  const [manualGas,     setManualGas]     = useState(null)  // string, or null = not typed
  const [routeGas,      setRouteGas]      = useState(null)  // string, or null = no multi-state route
  const [averageGas,    setAverageGas]    = useState('')
  const gasPrice  = manualGas ?? routeGas ?? averageGas
  const customGas = manualGas !== null || routeGas !== null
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
  const commonTrimIdx = useMemo(() => mostCommonTrimIdx(options), [options])
  const [mpgData,       setMpgData]       = useState(null)  // { city, highway, combined }
  const [mpgType,       setMpgType]       = useState('combined') // which MPG tab is active
  const [loadingMpg,    setLoadingMpg]    = useState(false)
  const [carError,      setCarError]      = useState('')

  // Manual MPG override (user types their own MPG instead of using the lookup)
  const [showManual,    setShowManual]    = useState(false)
  const [manualMpg,     setManualMpg]    = useState('')

  // ── Crew state ────────────────────────────────────────────────────────────
  const [passengers,    setPassengers]   = useState(1)       // number of passengers (not driver)
  const [splitMode,     setSplitMode]    = useState('even')  // 'even' or 'cover'

  // ── Driver payment handles (arrays to support multiple contacts per method) ─
  const [venmoHandles,   setVenmoHandles]   = useState([''])
  const [cashAppHandles, setCashAppHandles] = useState([''])
  const [zelleContacts,  setZelleContacts]  = useState([''])
  const [appleContacts,  setAppleContacts]  = useState([''])

  // ── Passenger phone numbers for payment requests ──────────────────────────
  const [passengerContacts, setPassengerContacts] = useState([''])  // phone or email, per row
  const [openedRequests,    setOpenedRequests]    = useState(new Set())  // rows whose message was opened

// ── Tolls ─────────────────────────────────────────────────────────────────
  const [manualTolls,      setManualTolls]      = useState(null)  // string, or null = not typed
  const [tollVehicleType,  setTollVehicleType]  = useState('2AxlesAuto')
  const [storedRouteCoords,setStoredRouteCoords]= useState(null)
  const [tollResult,       setTollResult]       = useState(null)  // { coords, type, amount } of the last estimate
  // An estimate only counts for the route and vehicle it was made for
  const tollsReady     = tollResult !== null && tollResult.coords === storedRouteCoords && tollResult.type === tollVehicleType
  const tollStatus     = !storedRouteCoords ? 'idle' : !tollsReady ? 'loading' : tollResult.amount === null ? 'failed' : 'done'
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
  const [tankGallons,     setTankGallons]     = useState('')   // optional tank size for pit-stop calc

  // ── County state ──────────────────────────────────────────────────────────
  const [county,         setCounty]         = useState('')   // selected county name
  const [counties,       setCounties]       = useState([])   // list of all counties for the state
  const [loadingCounties,setLoadingCounties]= useState(false)

  // ── Geolocation state ─────────────────────────────────────────────────────
  const [detectingLocation,    setDetectingLocation]    = useState(false)
  const [detectingAddressLoc,  setDetectingAddressLoc]  = useState(false)
  const [detectedLocation,     setDetectedLocation]     = useState(null) // { city, county, state }
  const [locationError,        setLocationError]        = useState(null)
  const [locationDenied,       setLocationDenied]       = useState(false) // true when blocked by settings
  const [showManualState,      setShowManualState]      = useState(false)

  // ── Map + UI state ────────────────────────────────────────────────────────
  const [showMap,     setShowMap]     = useState(false)
  const [mapMode,     setMapMode]     = useState('gas')  // 'gas' | 'electric'
  const [mapPrices,   setMapPrices]   = useState(null)   // live EIA prices for all 50 states

  const resultRef      = useRef(null)
  const previewBlobRef = useRef(null)
  const routeRunRef    = useRef(0)   // bumped to make a running route lookup's late results be ignored

  // ── EV mode ───────────────────────────────────────────────────────────────
  const [isEV,           setIsEV]           = useState(false)
  const [electricityRate, setElectricityRate] = useState('0.16') // $/kWh
  const [milesPerKwh,    setMilesPerKwh]    = useState('')       // mi/kWh

  // ── Custom split percentages (one per passenger) ──────────────────────────
  const [customShares, setCustomShares] = useState([])
  const [sharesEdited, setSharesEdited] = useState(false)  // someone typed a share themselves
  // Which passenger row the "Send your share" button below represents, in
  // custom-split mode — there's no per-user login, so the viewer has to say
  // which passenger they are before we can show them the right amount.
  const [viewerShareIdx, setViewerShareIdx] = useState(0)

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
    const link = parseShareParams(window.location.search)
    setMiles(link.miles)
    setState(link.state)
    setPassengers(link.passengers)
    setSplitMode(link.splitMode)
    setRoundTrip(link.roundTrip)
    if (link.tolls) setManualTolls(link.tolls)
    if (link.isEV) {
      setIsEV(true)
      setMilesPerKwh(link.efficiency)
      if (link.electricityRate) setElectricityRate(link.electricityRate)
    } else {
      if (link.gasPrice) setManualGas(link.gasPrice)
      if (link.efficiency) { setShowManual(true); setManualMpg(link.efficiency) }
    }
    if (link.customShares.length) { setCustomShares(link.customShares); setSharesEdited(true) }
    if (link.venmo)   setVenmoHandles([link.venmo])
    if (link.cashApp) setCashAppHandles([link.cashApp])
  }, [])

  // Keep one custom share per passenger.
  useEffect(() => {
    if (splitMode !== 'custom' || passengers === 0) return
    setCustomShares(prev => resizeShares(prev, passengers, sharesEdited))
  }, [passengers, splitMode, sharesEdited])

  // ── Share helpers ──────────────────────────────────────────────────────────

  // Build a URL that opens the calculator with this trip filled in.
  function buildShareURL() {
    const params = buildShareParams({
      miles, state, isEV, gasPrice, electricityRate, passengers, splitMode, customShares,
      roundTrip, tolls,
      efficiency: liveResult?.efficiency,
      venmo:   venmoHandles.find(h => h.trim()),
      cashApp: cashAppHandles.find(h => h.trim()),
      perPerson: liveResult?.perPerson,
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

  // ── Contact array helpers ─────────────────────────────────────────────────
  function addContact(setter)         { setter(prev => [...prev, '']) }
  function removeContact(setter, idx) { setter(prev => prev.filter((_, i) => i !== idx)) }
  function updateContact(setter, idx, val) {
    setter(prev => prev.map((v, i) => i === idx ? val : v))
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
    const venmo    = venmoHandles.find(h => h.trim())
    const cashApp  = cashAppHandles.find(h => h.trim())
    const zelle    = zelleContacts.find(c => c.trim())
    const owed     = result.splitMode === 'custom'
      ? (result.customAmounts?.[idx] ?? result.perPerson)
      : result.perPerson
    const amount   = owed.toFixed(2)
    const tripInfo = `${Math.round(result.miles)}-mile trip, ${result.mpg} ${result.isEV ? 'mi/kWh' : 'mpg'}`
    let msg
    if (venmo) {
      msg = `Hey! Your gas share for our ${tripInfo} is $${amount}. Tap to pay on Venmo: https://venmo.com/u/${venmo}?txn=pay&amount=${amount}&note=Split%20Tank — or search @${venmo} in the Venmo app.`
    } else if (cashApp) {
      msg = `Hey! Your gas share for our ${tripInfo} is $${amount}. Tap to pay on Cash App: https://cash.app/$${cashApp}/${amount} — or search $${cashApp} in Cash App.`
    } else if (zelle) {
      msg = `Hey! Your gas share for our ${tripInfo} is $${amount}. You can Zelle me at ${zelle.trim()} — calculated on Split Tank (splittank.com)`
    } else {
      msg = `Hey! Your gas share for our ${tripInfo} is $${amount}. Pay me back when you get a chance — calculated on Split Tank (splittank.com)`
    }
    window.location.href = isEmail(contact)
      ? buildMailtoUrl(contact, `Your gas share: $${amount}`, msg)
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
  // Fallback: OSM node + way detection — inflation-adjusted per-event/per-mile rates.
  async function estimateTolls(routeCoords, vehicleType = tollVehicleType) {
    if (!routeCoords?.length) return null

    // ── Primary: TomTom (toll road detection for exact origin→destination) ──
    try {
      const first = routeCoords[0]
      const last  = routeCoords[routeCoords.length - 1]
      const [r, inflationMult] = await Promise.all([
        fetch('/api/tolls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fromLat: first[1], fromLon: first[0],
            toLat:   last[1],  toLon:   last[0],
            vehicleType,
          }),
        }),
        fetchTollInflationMultiplier(),
      ])
      if (r.ok) {
        const data = await r.json()
        if (data.tollMiles != null) {
          const baseRate = TOLL_RATE_PER_MILE[vehicleType] ?? TOLL_RATE_PER_MILE['2AxlesAuto']
          return parseFloat((data.tollMiles * baseRate * inflationMult).toFixed(2))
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
    const [overpassRes, geoRes, inflationMultiplier] = await Promise.all([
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
      fetchTollInflationMultiplier(),
    ])

    const elements = (await overpassRes.json()).elements || []
    if (!elements.length) return 0

    const geoData   = geoRes ? await geoRes.json().catch(() => null) : null
    const stateName = geoData?.address?.state ?? null
    const ratePerEvent = getTollRate(stateName) * inflationMultiplier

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
    const PER_MILE_RATE = 0.10 * inflationMultiplier  // ~$0.10/mile US average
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
    if (miles === routeMiles) setMiles('')
    setRouteMiles('')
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
        setRouteError("Couldn't find one or both locations. Try adding a city or state, or use a well-known landmark name.")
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
      setMiles(totalMiles.toFixed(1))
      setRouteMiles(totalMiles.toFixed(1))

      // Detect state boundaries along the route in the background so the UI
      // isn't blocked — state breakdown + weighted gas price appear once ready.
      setDetectingStates(true)
      detectRouteStates(route.geometry?.coordinates, totalMiles).then(result => {
        if (isStale()) return
        setDetectingStates(false)
        if (!result) return
        setRouteSegments(result.segments)
        if (result.segments[0]?.state) setState(result.segments[0].state)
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
      if (!isStale()) setRouteError('Route lookup failed. Try entering miles manually.')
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

  // Reload the county list whenever the selected state changes.
  // The dependency array [state] means this effect re-runs each time `state` changes.
  useEffect(() => {
    setCounty('')    // clear the previously selected county
    setCounties([])
    if (!state) return
    setLoadingCounties(true)
    fetchCounties(state)
      .then(list => { setCounties(list); setLoadingCounties(false) })
      .catch(() => setLoadingCounties(false))
  }, [state])

  // After counties load, auto-select the county that GPS detected.
  // normalizeCounty strips "County" suffix so "Harris County" matches "harris".
  useEffect(() => {
    if (!detectedLocation?.county || counties.length === 0 || county) return
    const detected = normalizeCounty(detectedLocation.county)
    const match = counties.find(c => normalizeCounty(c) === detected)
    if (match) setCounty(match)
  }, [counties, detectedLocation])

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
          const addr = data.address || {}
          const stateName = addr.state
          const county = addr.county || addr.city_district || null
          const city = addr.city || addr.town || addr.village || null

          if (stateName && STATE_GAS_PRICES[stateName]) {
            setState(stateName)
            setDetectedLocation({ city, county, state: stateName })
            setShowManualState(false)
          } else {
            setLocationError('Could not determine your state. Select manually below.')
            setShowManualState(true)
          }
        } catch {
          setLocationError('Location lookup failed. Select your state manually.')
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
          setLocationError('Could not get location. Select your state manually.')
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
      const addr = data.address || {}
      const stateName = addr.state
      const city = addr.city || addr.town || addr.village || null
      const county = addr.county || addr.city_district || null
      if (stateName && STATE_GAS_PRICES[stateName]) {
        setState(stateName)
        setDetectedLocation({ city, county, state: stateName })
        setShowManualState(false)
      } else {
        setLocationError("Couldn't determine your state from that address.")
        setShowManualState(true)
      }
    } catch {
      setLocationError('Location lookup failed. Select your state manually.')
      setShowManualState(true)
    }
    setDetectingAddressLoc(false)
  }

  // Load the list of model years once on mount.
  useEffect(() => {
    getYears()
      .then(setYears)
      .catch(() => setCarError('Could not load vehicle data. Enter MPG manually below.'))
  }, [])

  // Year → fetch makes; clear everything downstream.
  useEffect(() => {
    if (!year) return
    setMake(''); setMakes([]); setModel(''); setModels([])
    setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    if (!years.includes(year)) return
    setLoadingMakes(true)
    getMakes(year)
      .then(setMakes)
      .catch(() => setCarError('Could not load makes.'))
      .finally(() => setLoadingMakes(false))
  }, [year, years])

  // Make → fetch models; clear everything downstream.
  useEffect(() => {
    if (!make || !makes.includes(make)) return
    setModel(''); setModels([]); setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    setLoadingModels(true)
    getModels(year, make)
      .then(setModels)
      .catch(() => setCarError('Could not load models.'))
      .finally(() => setLoadingModels(false))
  }, [make, makes])

  // Model → fetch trims; auto-select if only one exists.
  useEffect(() => {
    if (!model || !models.includes(model)) return
    setOptions([]); setOptionId(''); setOptionText(''); setMpgData(null); setCarError('')
    setLoadingMpg(true)
    getOptions(year, make, model)
      .then(opts => {
        setOptions(opts)
        if (opts.length === 1) {
          setOptionId(opts[0].value)
          setOptionText(opts[0].text)
        } else setLoadingMpg(false)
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
        setManualMpg('')
        if (data.isEV) {
          setIsEV(true)
          if (data.combMiPerKwh) setMilesPerKwh(String(data.combMiPerKwh))
        } else {
          setIsEV(false)
          if (!data.combined && !data.city && !data.highway) {
            setCarError('No MPG data for this vehicle. Enter it manually.')
          }
        }
      })
      .catch(() => setCarError('Could not load vehicle data. Enter values manually.'))
      .finally(() => setLoadingMpg(false))
  }, [optionId])

  // Fetch the live gas price whenever state, county, or EV-mode changes.
  // A typed or route price takes precedence over it. Skipped in EV mode
  // (electricity rate is entered manually). Including isEV in deps means toggling
  // EV off automatically re-fetches the state gas price.
  useEffect(() => {
    if (!state || isEV) return
    // Guards against a stale response overwriting a newer one: if state/county
    // changes again before this fetch resolves, `cancelled` skips applying it.
    let cancelled = false
    setLivePriceDate(null)
    setLivePriceLabel(null)
    setLivePriceSource(null)
    fetchStateGasPrice(state, county || null).then(result => {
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
  }, [state, county, isEV])

  // Estimate tolls for each new route, and again when the vehicle type changes
  // (trucks pay different rates). `cancelled` drops a slow, outdated estimate.
  useEffect(() => {
    if (!storedRouteCoords) return
    let cancelled = false
    estimateTolls(storedRouteCoords, tollVehicleType)
      .catch(() => null)
      .then(amount => {
        if (!cancelled) setTollResult({ coords: storedRouteCoords, type: tollVehicleType, amount })
      })
    return () => { cancelled = true }
  }, [storedRouteCoords, tollVehicleType]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch live prices for all 50 states once on mount so the heat map
  // shows EIA weekly data instead of the static fallback prices.
  useEffect(() => {
    fetchAllStatePrices().then(prices => { if (prices) setMapPrices(prices) })
  }, [])

  // ── Computed values ───────────────────────────────────────────────────────
  const activeMpg = () => {
    if (showManual && manualMpg) return positive(manualMpg)
    if (!mpgData) return null
    return mpgData[mpgType] ?? null   // mpgType is 'city', 'highway', or 'combined'
  }

  const liveResult = (() => {
    const m = positive(miles)
    if (!m) return null
    const effectiveMiles = roundTrip ? m * 2 : m

    let gallons, mpg, gasCost, effectiveGp

    if (isEV) {
      const eff  = positive(milesPerKwh)
      const rate = positive(electricityRate)
      if (!eff || !rate) return null
      gallons    = effectiveMiles / eff   // gallons = kWh in EV context
      mpg        = eff
      gasCost    = gallons * rate
      effectiveGp = rate
    } else {
      const gp = positive(gasPrice)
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
      mpg: Number(mpg.toFixed(isEV ? 2 : 1)),       // rounded, for display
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

  // Scroll the result card into view the first time a result appears.
  useEffect(() => {
    if (liveResult) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [liveResult !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  // Trip title shown above the road scene, e.g. "Orlando to Atlanta".
  // Uses the first comma part of each address ("Orlando, FL, USA" → "Orlando").
  const placeName = s => s.split(',')[0].trim()
  const tripHeadline = placeName(tripFrom) && placeName(tripTo)
    ? { from: placeName(tripFrom), to: placeName(tripTo) }
    : null

  const tripSummary = (() => {
    if (!liveResult) return 'Enter a route below to see who owes what.'
    const mi = `${Math.round(liveResult.miles)} miles`
    const n = liveResult.passengers
    if (n === 0) return `${mi} · solo trip · $${liveResult.totalCost.toFixed(2)}`
    if (liveResult.splitMode === 'custom') return `${mi} · ${n + 1} people · $${liveResult.totalCost.toFixed(2)} total`
    if (liveResult.splitMode === 'cover') return `${mi} · ${n} passenger${n > 1 ? 's' : ''} · $${liveResult.perPerson.toFixed(2)} each`
    return `${mi} · ${n + 1} people · $${liveResult.perPerson.toFixed(2)} each`
  })()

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
          <p className="trip-hero-sub">{tripSummary}</p>
        </div>
      </section>

      {/* Decorative road scene banner — switches to a night drive 7pm–6am */}
      <RoadHero night={isNight} />

      <main className="app-main">
       {/* Steps 1–3 (inputs). Step markers and the connecting route line are
           drawn in CSS (counters on .card), so the sections stay plain. */}
       <div className="step-col">

        {/* ── TRIP DETAILS ──────────────────────────────────────────────────── */}
        <section className="card">
          <div className="section-header">
            <span className="section-title">Trip Details</span>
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
              className={`fuel-toggle-btn${!isEV ? ' active' : ''}`}
              onClick={() => setIsEV(false)}
            >
              Gas
            </button>
            <button
              className={`fuel-toggle-btn${isEV ? ' active' : ''}`}
              onClick={() => setIsEV(true)}
            >
              Electric
            </button>
          </div>

          {/* Route calculator — primary input, always shown */}
          <div className="field">
            <label>From / To</label>
            <div className="route-fields">
                <PlaceAutocomplete
                  value={tripFrom}
                  onChange={v => { setTripFrom(v); clearRoute() }}
                  onSelect={setFromCoords}
                  placeholder="From — city, address, or place name"
                />
                <PlaceAutocomplete
                  value={tripTo}
                  onChange={v => { setTripTo(v); clearRoute() }}
                  onSelect={setToCoords}
                  placeholder="To — city, address, or place name"
                />
                <button
                  type="button"
                  className="route-btn"
                  onClick={fetchRoute}
                  disabled={routeLoading || !tripFrom.trim() || !tripTo.trim()}
                >
                  {routeLoading ? 'Calculating…' : 'Get Route & Miles'}
                </button>
                {routeError && <p className="route-error">{routeError}</p>}
                {cityRatio !== null && (
                  <p className="route-split">
                    {Math.round((1 - cityRatio) * 100)}% highway · {Math.round(cityRatio * 100)}% city
                    {mpgData?.city && mpgData?.highway && !showManual && ' — using split MPG for accuracy'}
                  </p>
                )}

                {/* Multi-state breakdown — shown once detectRouteStates finishes */}
                {detectingStates && (
                  <p className="route-states-loading">Detecting states along route…</p>
                )}
                {routeSegments.length > 1 && (() => {
                  // Pit-stop recommendations: fill up when range won't cover the next
                  // segment, or when the next state's price is >5% more expensive.
                  const mpg  = (showManual && manualMpg) ? parseFloat(manualMpg) : (mpgData?.[mpgType] ?? null)
                  const manualTank = parseFloat(tankGallons)
                  const tank = manualTank > 0 ? manualTank : (estimateTankSize(mpgData?.vclass) ?? null)
                  const tankIsEstimate = !(manualTank > 0) && tank != null
                  const range = (mpg && tank) ? mpg * tank : null
                  const pitStopIdx = new Set()
                  if (range) {
                    let milesSinceFill = 0
                    for (let i = 0; i < routeSegments.length - 1; i++) {
                      milesSinceFill += routeSegments[i].miles
                      const remaining  = range - milesSinceFill
                      const nextMiles  = routeSegments[i + 1].miles
                      const cantMakeIt = remaining < nextMiles + 30
                      const nextPricier = routeSegments[i + 1]?.gasPrice && routeSegments[i]?.gasPrice &&
                                          routeSegments[i + 1].gasPrice > routeSegments[i].gasPrice * 1.05
                      if (cantMakeIt || nextPricier) {
                        pitStopIdx.add(i)
                        milesSinceFill = 0
                      }
                    }
                  }

                  const weightedAvg = averagePrice(routeSegments)

                  return (
                    <div className="route-states">
                      <div className="route-states-header">
                        <span>Route passes through {routeSegments.length} states</span>
                        <span>Weighted avg ${weightedAvg.toFixed(2)}/gal</span>
                      </div>
                      {tankIsEstimate && range && (
                        <p className="route-states-note">
                          Refuel tips based on ~{tank} gal estimated tank — enter your actual tank size below for accuracy.
                        </p>
                      )}
                      {routeSegments.map((seg, i) => (
                        <div className="route-state-row" key={i}>
                          <span className="route-state-name">{seg.state}</span>
                          <span className="route-state-miles">{Math.round(seg.miles)} mi</span>
                          <span className="route-state-price">
                            ${seg.gasPrice?.toFixed(2) ?? '—'}/gal
                          </span>
                          {pitStopIdx.has(i) && (
                            <span className="pit-stop-tag">Fill up here</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </div>
          </div>

          {/* Miles driven: a chip for the route's distance, otherwise a box to type in */}
          {routeMiles && !editingMiles ? (
            <div className="field">
              <div className="miles-auto-row">
                <span className="miles-auto-value">{routeMiles} miles</span>
                <button type="button" className="toggle-link" onClick={() => setEditingMiles(true)}>
                  edit
                </button>
              </div>
            </div>
          ) : (
            <div className="field">
              <label>
                Miles driven
                {routeMiles && (
                  <button type="button" className="toggle-link" onClick={() => { setMiles(routeMiles); setEditingMiles(false) }}>
                    use route distance
                  </button>
                )}
              </label>
              <NumberInput
                placeholder="e.g. 150"
                value={miles}
                onChange={e => setMiles(e.target.value)}
              />
            </div>
          )}

          {/* Location detection */}
          <div className="field">
            <label>Your location</label>

            {/* If location was already detected, show a chip instead of the button */}
            {detectedLocation ? (
              <div className="location-chip">
                <span className="location-chip-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg></span>
                <span className="location-chip-text">
                  {/* .filter(Boolean) removes falsy values (null, undefined, '') before joining */}
                  {[detectedLocation.city, detectedLocation.county, detectedLocation.state]
                    .filter(Boolean).join(' · ')}
                </span>
                <button
                  type="button"
                  className="location-chip-change"
                  onClick={() => { setDetectedLocation(null); setShowManualState(true) }}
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
                    <p className="location-error">{locationError}</p>
                    {locationDenied && (
                      <p className="location-hint">{getLocationHint()}</p>
                    )}
                  </div>
                )}

                {/* Show the manual state dropdown only if location failed or user chose it */}
                {showManualState ? (
                  <div className="manual-state-row">
                    <select value={state} onChange={e => setState(e.target.value)}>
                      <option value="">Select a state...</option>
                      {Object.keys(STATE_GAS_PRICES).sort().map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <button type="button" className="enter-manually-link" onClick={() => setShowManualState(true)}>
                    Enter state manually instead
                  </button>
                )}
              </>
            )}
          </div>

          {/* County dropdown — only shown for states with metro-level EIA data.
              For all other states every county maps to the same regional average,
              so the dropdown would be decorative noise. */}
          {state && METRO_STATES.has(state) && (
            <div className="field county-field">
              <label>County</label>
              <select
                value={county}
                onChange={e => setCounty(e.target.value)}
                disabled={loadingCounties}
              >
                <option value="">
                  {loadingCounties ? 'Loading…' : 'All counties (state average)'}
                </option>
                {counties.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              {/* Show which metro area data source is being used */}
              {county && livePriceLabel && (
                <p className="county-note">Using {livePriceLabel} prices</p>
              )}
            </div>
          )}

          {/* Gas price / electricity rate — switches label and behaviour in EV mode */}
          {isEV ? (
            <div className="field">
              <label>Electricity rate ($/kWh)</label>
              <NumberInput
                placeholder="e.g. 0.16"
                value={electricityRate}
                onChange={e => setElectricityRate(e.target.value)}
              />
              <p className="county-note">National avg ~$0.16/kWh · check your utility bill for your exact rate</p>
            </div>
          ) : (
            <div className="field">
              <label>
                Gas price ($/gal)
                {/* Badge: route weighted avg (multi-state), live EIA/AAA, or state avg */}
                {manualGas === null && routeGas !== null ? (
                  <span className="badge badge-route">Route weighted avg</span>
                ) : state && !customGas ? (
                  <span className="badge">
                    {livePriceDate
                      ? `${livePriceSource === 'AAA' ? 'AAA' : 'EIA'} · ${livePriceDate}${livePriceLabel ? ` · ${livePriceLabel}` : ''}`
                      : 'State avg'}
                  </span>
                ) : null}
              </label>

              {(county || detectedLocation?.county) && !customGas && !livePriceLabel && (
                <p className="county-note">
                  {county || detectedLocation.county} — using {state} weekly average.
                  Tap the price to enter your local pump price.
                </p>
              )}

              <div className="gas-price-row">
                <NumberInput
                  placeholder="e.g. 3.45"
                  value={gasPrice}
                  onChange={e => setManualGas(e.target.value)}
                />
                {manualGas !== null && (routeGas !== null || state) && (
                  <button type="button" className="reset-btn" onClick={() => setManualGas(null)}>
                    {routeGas !== null ? 'Use route avg' : 'Reset to avg'}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* ── THE CAR ───────────────────────────────────────────────────────── */}
        <section className="card">
          <span className="section-title">{isEV ? 'The Vehicle (Efficiency)' : 'The Car (Mileage)'}</span>

          {/* Vehicle lookup — always shown for both EV and gas modes.
              Selecting an EV trim auto-switches to EV mode and fills mi/kWh from EPA data. */}
          <>
              {isEV && !mpgData?.isEV && (
                <p className="county-note" style={{marginBottom: 8}}>
                  Select your EV below to auto-fill efficiency from EPA data, or enter mi/kWh manually.
                </p>
              )}
              <div className="car-grid">
                <div className="field">
                  <label>Year</label>
                  <Combobox
                    options={years.map(String)}
                    value={year}
                    onChange={setYear}
                    placeholder="e.g. 2022"
                  />
                </div>

                <div className="field">
                  <label>Make</label>
                  <Combobox
                    options={makes}
                    value={make}
                    onChange={setMake}
                    placeholder={loadingMakes ? 'Loading…' : year ? 'e.g. Tesla' : 'Enter year first'}
                    disabled={!year || loadingMakes}
                  />
                </div>

                <div className="field">
                  <label>Model</label>
                  <Combobox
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
                  <label>Trim / Engine</label>
                  <Combobox
                    options={options.map((o, i) =>
                      i === commonTrimIdx ? `${o.text} (Most Common)` : o.text
                    )}
                    value={optionText}
                    onChange={text => {
                      setOptionText(text)
                      const match = options.find((o, i) =>
                        text === (i === commonTrimIdx ? `${o.text} (Most Common)` : o.text)
                      )
                      setOptionId(match ? match.value : '')
                    }}
                    placeholder="Type or select trim…"
                  />
                </div>
              )}
            </>

          {loadingMpg && <p className="loading-text">Loading vehicle data...</p>}
          {carError && !loadingMpg && <p className="car-error">{carError}</p>}

          {/* EV mode: EPA badges + mi/kWh input */}
          {isEV ? (
            <>
              {mpgData?.isEV && (
                <div className="ev-specs-row">
                  {mpgData.epaRange && (
                    <span className="ev-spec-badge">
                      EPA range: {mpgData.epaRange} mi
                    </span>
                  )}
                  {mpgData.combMiPerKwh && (
                    <span className="ev-spec-badge">
                      {mpgData.combMiPerKwh} mi/kWh combined
                    </span>
                  )}
                  {mpgData.cityMiPerKwh && (
                    <span className="ev-spec-badge">
                      {mpgData.cityMiPerKwh} mi/kWh city
                    </span>
                  )}
                  {mpgData.highwayMiPerKwh && (
                    <span className="ev-spec-badge">
                      {mpgData.highwayMiPerKwh} mi/kWh hwy
                    </span>
                  )}
                </div>
              )}
              <div className="field">
                <label>Efficiency (mi/kWh)
                  {mpgData?.isEV && milesPerKwh && <span className="badge">EPA data</span>}
                </label>
                <div className="manual-mpg-row">
                  <NumberInput
                    placeholder="e.g. 4.0"
                    value={milesPerKwh}
                    onChange={e => setMilesPerKwh(e.target.value)}
                  />
                  <span>mi/kWh</span>
                </div>
                {!mpgData?.isEV && (
                  <p className="county-note" style={{marginTop: 6}}>Typical: 3–5 mi/kWh · find it on your car's dashboard or EPA spec sheet</p>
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
                        className={`mpg-tab${mpgType === t ? ' active' : ''}`}
                        onClick={() => setMpgType(t)}
                      >
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </button>
                    ))}
                  </div>
                  <div className="mpg-value">
                    <span className="mpg-number">{mpgData[mpgType] ?? '--'}</span>
                    <span className="mpg-label">MPG</span>
                  </div>
                </div>
              )}

              {/* Manual MPG entry */}
              <div className="manual-mpg-toggle">
                {!showManual ? (
                  <button onClick={() => setShowManual(true)}>
                    Enter MPG manually instead
                  </button>
                ) : (
                  <>
                    <div className="manual-mpg-row">
                      <NumberInput
                        placeholder="e.g. 28"
                        value={manualMpg}
                        onChange={e => setManualMpg(e.target.value)}
                      />
                      <span>MPG</span>
                    </div>
                    {mpgData && (
                      <button onClick={() => { setShowManual(false); setManualMpg('') }}>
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
              <label>
                Tank size (gal)
                <span className="badge badge-optional">optional</span>
              </label>
              <NumberInput
                placeholder="Check fuel filler door or owner's manual"
                value={tankGallons}
                onChange={e => setTankGallons(e.target.value)}
              />
              {routeSegments.length > 1 && tankGallons && (
                <p className="county-note">Used to recommend the best states to fill up in.</p>
              )}
              {routeSegments.length > 1 && !tankGallons && (
                <p className="county-note">Enter to get refuel tips for your multi-state route.</p>
              )}
            </div>
          )}
        </section>

        {/* ── TOLLS ────────────────────────────────────────────────────────── */}
        <section className="card">
          <span className="section-title">Tolls</span>
          <p className="payment-info-hint">
            {tollStatus === 'loading'
              ? 'Estimating tolls on your route…'
              : tollStatus === 'failed'
              ? 'Couldn’t estimate tolls for this route. Enter them if you paid any.'
              : tollsEstimated
              ? tolls === '0'
                ? 'No tolls detected on this route — edit if you know otherwise.'
                : 'Auto-estimated from your route — edit if you know the exact amount.'
              : 'Tolls are auto-filled when you look up a route above.'}
          </p>
          <div className="fuel-toggle-row">
            {[
              { value: '2AxlesAuto', label: 'Car / SUV' },
              { value: '3Axles',     label: 'Truck / Van' },
              { value: '5Axles',     label: 'Semi / 18-wheeler' },
            ].map(opt => (
              <button
                key={opt.value}
                className={`fuel-toggle-btn${tollVehicleType === opt.value ? ' active' : ''}`}
                onClick={() => setTollVehicleType(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="field">
            <label>
              Total tolls ($)
              {tollsEstimated && <span className="badge">estimated</span>}
              {manualTolls !== null && estimatedTolls !== null && (
                <button type="button" className="toggle-link" onClick={() => setManualTolls(null)}>
                  use estimate
                </button>
              )}
            </label>
            <NumberInput
              placeholder="e.g. 8.50"
              value={tolls}
              onChange={e => setManualTolls(e.target.value)}
            />
          </div>
        </section>

       </div>

       {/* Steps 4–5 (result + payment). Sits beside steps 1–3 on wide screens. */}
       <div className="step-col">

        {/* ── THE TOTAL ─────────────────────────────────────────────────────── */}
        <section className="card result-card" ref={resultRef}>
          <span className="section-title">The Total</span>

          <div className="field">
            <label>Passengers (not counting the driver)</label>
            <div className="counter-row">
              <button
                className="counter-btn"
                onClick={() => setPassengers(p => Math.max(0, p - 1))}
                disabled={passengers <= 0}
              >
                −
              </button>
              <span className="counter-val">{passengers}</span>
              <button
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
              <label>How should gas be split?</label>
              <div className="split-options">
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
                    <p>Passengers split the full gas cost between themselves</p>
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
                      ${(liveResult.customAmounts[i] ?? 0).toFixed(2)}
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
                  <span className="stat-label">{liveResult.isEV ? 'kWh used' : 'Gas used'}</span>
                  <span className="stat-value">{liveResult.gallons.toFixed(2)} {liveResult.isEV ? 'kWh' : 'gal'}</span>
                </div>
                <div className="stat">
                  <span className="stat-label">{liveResult.tollAmount > 0 ? (liveResult.isEV ? 'Elec. cost' : 'Gas cost') : (liveResult.isEV ? 'Elec. cost' : 'Total gas cost')}</span>
                  <span className="stat-value">${liveResult.gasCost.toFixed(2)}</span>
                </div>
                {liveResult.tollAmount > 0 && (
                  <div className="stat">
                    <span className="stat-label">Tolls</span>
                    <span className="stat-value">${liveResult.tollAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'Efficiency' : 'MPG used'}</span>
                  <span className="stat-value">{liveResult.mpg} {liveResult.isEV ? 'mi/kWh' : 'mpg'}</span>
                </div>
                <div className="stat">
                  <span className="stat-label">{liveResult.isEV ? 'Rate/kWh' : 'Price/gal'}</span>
                  <span className="stat-value">${liveResult.gp.toFixed(2)}</span>
                </div>
              </div>

              {/* Custom split breakdown — shown instead of the single big number */}
              {liveResult.splitMode === 'custom' && liveResult.customAmounts ? (
                <div className="custom-split-result">
                  {liveResult.customAmounts.map((amt, i) => (
                    <div key={i} className="custom-split-result-row">
                      <span>Passenger {i + 1} ({customShares[i]}%)</span>
                      <span className="custom-split-result-amount">${amt.toFixed(2)}</span>
                    </div>
                  ))}
                  {liveResult.driverPct > 0.05 && (
                    <div className="custom-split-result-row custom-split-result-driver">
                      <span>Driver ({liveResult.driverPct.toFixed(1)}%)</span>
                      <span className="custom-split-result-amount">${liveResult.driverAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="custom-split-result-total">
                    Total: ${liveResult.totalCost.toFixed(2)}
                  </div>
                </div>
              ) : (
                /* Big per-person number — the main result */
                <div className="per-person-box">
                  <span className="per-person-label">
                    {liveResult.passengers === 0 ? 'Your trip cost' : 'Each passenger owes'}
                  </span>
                  <span className="per-person-amount">${liveResult.perPerson.toFixed(2)}</span>
                  <p className="per-person-note">
                    {liveResult.passengers === 0
                      ? 'Solo trip — no one to split with'
                      : liveResult.splitMode === 'even'
                      ? `${liveResult.passengers + 1} people splitting evenly`
                      : `${liveResult.passengers} passenger${liveResult.passengers > 1 ? 's' : ''} covering the driver`
                    }
                  </p>
                </div>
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
          <span className="section-title">Driver payment info</span>
          <p className="payment-info-hint">
            Optional — fill in the driver's handles so passengers get a direct pay link.
          </p>

          {/* Payment handle inputs — each method supports multiple contacts */}
          <div className="payment-handles">

            {/* Venmo */}
            <div className="field">
              <label>Venmo username</label>
              {venmoHandles.map((h, i) => (
                <div className="handle-input-row multi-contact-row" key={i}>
                  <span className="handle-prefix venmo-prefix">@</span>
                  <input
                    type="text"
                    placeholder="username"
                    value={h}
                    onChange={e => updateContact(setVenmoHandles, i, e.target.value.replace(/^@/, ''))}
                  />
                  {venmoHandles.length > 1 && (
                    <button type="button" className="remove-contact-btn" onClick={() => removeContact(setVenmoHandles, i)}>✕</button>
                  )}
                </div>
              ))}
              <button type="button" className="add-contact-btn" onClick={() => addContact(setVenmoHandles)}>+ add</button>
            </div>

            {/* Cash App */}
            <div className="field">
              <label>Cash App $cashtag</label>
              {cashAppHandles.map((h, i) => (
                <div className="handle-input-row multi-contact-row" key={i}>
                  <span className="handle-prefix cashapp-prefix">$</span>
                  <input
                    type="text"
                    placeholder="cashtag"
                    value={h}
                    onChange={e => updateContact(setCashAppHandles, i, e.target.value.replace(/^\$/, ''))}
                  />
                  {cashAppHandles.length > 1 && (
                    <button type="button" className="remove-contact-btn" onClick={() => removeContact(setCashAppHandles, i)}>✕</button>
                  )}
                </div>
              ))}
              <button type="button" className="add-contact-btn" onClick={() => addContact(setCashAppHandles)}>+ add</button>
            </div>

            {/* Zelle */}
            <div className="field">
              <label>Zelle</label>
              {zelleContacts.map((c, i) => (
                <div className="multi-contact-row" key={i}>
                  <input
                    type="text"
                    placeholder="phone or email"
                    value={c}
                    onChange={e => updateContact(setZelleContacts, i, e.target.value)}
                  />
                  {zelleContacts.length > 1 && (
                    <button type="button" className="remove-contact-btn" onClick={() => removeContact(setZelleContacts, i)}>✕</button>
                  )}
                </div>
              ))}
              <button type="button" className="add-contact-btn" onClick={() => addContact(setZelleContacts)}>+ add</button>
            </div>

            {/* Apple Pay */}
            <div className="field">
              <label>Apple Pay</label>
              {appleContacts.map((c, i) => (
                <div className="multi-contact-row" key={i}>
                  <input
                    type="text"
                    placeholder="phone number"
                    value={c}
                    onChange={e => updateContact(setAppleContacts, i, e.target.value)}
                  />
                  {appleContacts.length > 1 && (
                    <button type="button" className="remove-contact-btn" onClick={() => removeContact(setAppleContacts, i)}>✕</button>
                  )}
                </div>
              ))}
              <button type="button" className="add-contact-btn" onClick={() => addContact(setAppleContacts)}>+ add</button>
            </div>
          </div>

          {/* Send your share — appears once the calculator has a result.
              In custom-split mode, passengers owe different amounts, so the
              viewer picks which passenger row is theirs before we show a total. */}
          {canSend ? (
            <>
              {liveResult.splitMode === 'custom' && liveResult.customAmounts?.length > 1 && (
                <div className="field viewer-share-picker">
                  <label>Which passenger are you?</label>
                  <select
                    value={Math.min(viewerShareIdx, liveResult.customAmounts.length - 1)}
                    onChange={e => setViewerShareIdx(Number(e.target.value))}
                  >
                    {liveResult.customAmounts.map((amt, i) => (
                      <option key={i} value={i}>Passenger {i + 1} — ${amt.toFixed(2)}</option>
                    ))}
                  </select>
                </div>
              )}
              <PaymentButtons
                amount={(
                  liveResult.splitMode === 'custom'
                    ? (liveResult.customAmounts?.[Math.min(viewerShareIdx, liveResult.customAmounts.length - 1)] ?? liveResult.perPerson)
                    : liveResult.perPerson
                ).toFixed(2)}
                venmoHandle={venmoHandles.find(h => h.trim()) || ''}
                cashAppHandle={cashAppHandles.find(h => h.trim()) || ''}
                zelleContact={zelleContacts.find(c => c.trim()) || ''}
                appleContact={appleContacts.find(c => c.trim()) || ''}
              />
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
              <p className="payment-heading">Request from passengers</p>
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
                      {liveResult.passengers > 1 && `Passenger ${i + 1} · `}${rowAmount.toFixed(2)}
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
              {(venmoHandles.find(h => h.trim()) || cashAppHandles.find(h => h.trim()) || zelleContacts.find(c => c.trim())) && (
                <div className="request-fallback">
                  <p className="request-fallback-label">If the link doesn't open, share your handle directly:</p>
                  {venmoHandles.find(h => h.trim()) && (
                    <span className="request-fallback-handle">Venmo: @{venmoHandles.find(h => h.trim())}</span>
                  )}
                  {cashAppHandles.find(h => h.trim()) && (
                    <span className="request-fallback-handle">Cash App: ${cashAppHandles.find(h => h.trim())}</span>
                  )}
                  {zelleContacts.find(c => c.trim()) && (
                    <span className="request-fallback-handle">Zelle: {zelleContacts.find(c => c.trim())}</span>
                  )}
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
                {mapMode === 'electric' ? 'See electricity rates by state' : 'See live gas prices by state'}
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
                className={`map-mode-btn${mapMode === 'gas' ? ' active' : ''}`}
                onClick={() => setMapMode('gas')}
              >
                Gas
              </button>
              <button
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
              ? <ElectricityRateMap selectedState={state} electricityRate={electricityRate} />
              : <GasPriceMap selectedState={state} selectedPrice={gasPrice} mapPrices={mapPrices} />
            }
          </Suspense>
        )}
      </div>

      <RoadGallery />

      <footer className="app-footer">
        {isEV ? 'Electricity rate entered manually.' : 'Gas prices sourced from AAA (daily) with EIA as fallback.'}
      </footer>
    </div>
  )
}
