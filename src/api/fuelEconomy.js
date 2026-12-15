// fuelEconomy.js
// Fetches vehicle data from the U.S. Dept. of Energy's FuelEconomy.gov REST API.
// The API works as a cascade of dependent calls:
//   1. getYears()         → list of model years (e.g. 2024, 2023, ...)
//   2. getMakes(year)     → list of makes for that year (e.g. Toyota, Ford)
//   3. getModels(y, make) → list of models (e.g. RAV4, Camry)
//   4. getOptions(...)    → list of trim/engine variants for that model
//   5. getVehicleMPG(id)  → city/highway/combined MPG for one specific trim
//
// Each step depends on the result of the previous one, which is why the
// UI dropdowns are enabled one at a time as the user makes selections.

// The live API is tried first so newly added cars show up. FuelEconomy.gov does
// go down, so every call falls back to a copy of the same EPA data in
// public/vehicles/ (regenerate it with scripts/build-vehicle-data.py).

// Base URL for all API requests
const BASE = 'https://www.fueleconomy.gov/ws/rest';

// Tell the API we want JSON back (it can also return XML)
const HEADERS = { Accept: 'application/json' };

// ─────────────────────────────────────────
// toArray — defensive helper
// The API sometimes returns a single object instead of an array when there's
// only one result. This normalizes both cases to always be an array.
// Example: { menuItem: {value:"2024"} } → [{value:"2024"}]
//          { menuItem: [{...},{...}]   } → [{...},{...}]
// ─────────────────────────────────────────
function toArray(x) {
  if (!x) return [];
  return Array.isArray(x) ? x : [x];
}

// How long to wait on the live API before using the bundled data
const TIMEOUT_MS = 5000;

// Set after the first live failure so the remaining dropdowns don't each wait
// on a service we already know is down. Resets on page reload.
let liveApiDown = false;

async function fetchLive(path) {
  if (liveApiDown) throw new Error('FuelEconomy.gov is unavailable');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, { headers: HEADERS, signal: controller.signal });
    if (!res.ok) throw new Error(`FuelEconomy.gov returned ${res.status}`);
    return await res.json();   // also throws if an HTML outage page comes back as 200
  } catch (err) {
    liveApiDown = true;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Bundled files, cached as promises so each one downloads at most once.
const bundledFiles = new Map();

function loadBundled(name) {
  if (!bundledFiles.has(name)) {
    const request = fetch(`/vehicles/${name}.json`).then(res => {
      if (!res.ok) throw new Error(`No bundled vehicle data for ${name}`);
      return res.json();
    });
    request.catch(() => bundledFiles.delete(name));   // allow a retry
    bundledFiles.set(name, request);
  }
  return bundledFiles.get(name);
}

// Fetch one menu from the live API, or the bundled copy if that fails or
// comes back empty.
async function getMenu(path, fromBundled) {
  try {
    const items = toArray((await fetchLive(path))?.menuItem);
    if (items.length > 0) return items;
  } catch {
    // fall through to the bundled data
  }
  return fromBundled();
}

const toMenuItems = values => values.map(value => ({ value, text: value }));

// Fetch all model years, sorted newest first (descending).
export async function getYears() {
  const items = await getMenu('/vehicle/menu/year',
    async () => toMenuItems(await loadBundled('years')));
  return items
    .map(i => i.value)                        // extract just the year string
    .sort((a, b) => Number(b) - Number(a));   // sort descending: 2025, 2024, ...
}

// Fetch all makes (brands) for a given year, sorted A-Z.
export async function getMakes(year) {
  const items = await getMenu(`/vehicle/menu/make?year=${year}`,
    async () => toMenuItems(Object.keys(await loadBundled(year))));
  return items.map(i => i.value).sort();
}

// Fetch all models for a given year + make.
// encodeURIComponent() escapes special chars so "General Motors" becomes
// "General%20Motors" — safe to put in a URL.
export async function getModels(year, make) {
  const items = await getMenu(
    `/vehicle/menu/model?year=${year}&make=${encodeURIComponent(make)}`,
    async () => toMenuItems(Object.keys((await loadBundled(year))[make] ?? {})));
  return items.map(i => i.value).sort();
}

// Fetch trim/engine options for a specific model.
// Returns objects with { value, text } — value is the numeric vehicle ID used
// to fetch MPG, text is the human-readable label shown in the dropdown.
export async function getOptions(year, make, model) {
  const items = await getMenu(
    `/vehicle/menu/options?year=${year}&make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`,
    async () => ((await loadBundled(year))[make]?.[model] ?? [])
      .map(trim => ({ value: trim.id, text: trim.text })));
  return items.map(i => ({ value: i.value, text: i.text }));
}

// Find one vehicle's record in the bundled data. IDs match the live API's.
async function getBundledVehicle(id, year) {
  const trims = Object.values(await loadBundled(year)).flatMap(models => Object.values(models).flat());
  const vehicle = trims.find(trim => trim.id === String(id));
  if (!vehicle) throw new Error('Vehicle not found in bundled data');
  return vehicle;
}

// Fetch MPG figures for a specific vehicle ID.
// The API returns many fields; we only need city08, highway08, comb08
// (the "08" suffix means the current EPA test cycle, introduced in 2008).
// Number() converts strings like "28" to the number 28.
// "|| null" turns 0 (which means "no data") into null so the UI knows to hide it.
// Typical tank sizes (gallons) by EPA vehicle class.
// Used as a fallback when the user hasn't entered their tank size manually.
const TANK_BY_CLASS = {
  'Minicompact Cars':            10,
  'Subcompact Cars':             12,
  'Compact Cars':                13,
  'Midsize Cars':                15,
  'Large Cars':                  17,
  'Small Station Wagons':        14,
  'Midsize Station Wagons':      16,
  'Small Pickup Trucks 2WD':     18,
  'Small Pickup Trucks 4WD':     18,
  'Standard Pickup Trucks 2WD':  22,
  'Standard Pickup Trucks 4WD':  22,
  'Small SUV 2WD':               15,
  'Small SUV 4WD':               15,
  'Standard SUV 2WD':            20,
  'Standard SUV 4WD':            20,
  'Minivan - 2WD':               20,
  'Minivan - 4WD':               20,
  'Cargo Vans':                  25,
  'Passenger Vans':              25,
}

export function estimateTankSize(vclass) {
  if (!vclass) return null
  // Exact match first, then partial match for edge cases
  if (TANK_BY_CLASS[vclass]) return TANK_BY_CLASS[vclass]
  const key = Object.keys(TANK_BY_CLASS).find(k => vclass.toLowerCase().includes(k.toLowerCase().split(' ')[0]))
  return key ? TANK_BY_CLASS[key] : 15  // 15 gal default if class is unrecognised
}

// year is only needed to find the vehicle in the bundled data.
export async function getVehicleMPG(id, year) {
  const data = await fetchLive(`/vehicle/${id}`).catch(() => getBundledVehicle(id, year));

  const isEV   = data.atvType === 'EV'
  const isPhev = data.atvType === 'PHEV' || data.atvType === 'Plug-in Hybrid'

  // kWh/100mi → mi/kWh conversion for EV efficiency fields
  const toMiPerKwh = v => {
    const n = Number(v)
    return n > 0 ? parseFloat((100 / n).toFixed(2)) : null
  }

  return {
    // Gas / MPGe figures (city08/highway08 are MPGe for EVs)
    city:     Number(data.city08)    || null,
    highway:  Number(data.highway08) || null,
    combined: Number(data.comb08)    || null,
    vclass:   data.VClass            || null,
    isEV,
    isPhev,
    // EV-specific: mi/kWh converted from EPA kWh/100mi
    cityMiPerKwh:    isEV ? toMiPerKwh(data.cityE)    : null,
    highwayMiPerKwh: isEV ? toMiPerKwh(data.highwayE) : null,
    combMiPerKwh:    isEV ? toMiPerKwh(data.combE)    : null,
    epaRange:        isEV ? (Number(data.range) || null) : null,
  };
}
