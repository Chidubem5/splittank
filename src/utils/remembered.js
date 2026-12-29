// remembered.js — the driver's car and payment info, kept in this browser only.
// { venmo, cashApp, zelle, apple, car: { year, make, model, optionId } | { manualMpg, units } | null }

const KEY = 'splittank_remembered_v1'

export function loadRemembered() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    return saved && typeof saved === 'object' ? saved : null
  } catch {
    return null   // storage blocked or unreadable
  }
}

// Returns false if the browser refused (e.g. storage blocked).
export function saveRemembered(info) {
  try {
    localStorage.setItem(KEY, JSON.stringify(info))
    return true
  } catch {
    return false
  }
}

export function forgetRemembered() {
  try { localStorage.removeItem(KEY) } catch { /* nothing was stored */ }
}
