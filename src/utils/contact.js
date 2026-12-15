// contact.js — routes a passenger payment request to email or SMS depending
// on what the driver typed, matching the "phone or email" pattern the Zelle
// field already uses elsewhere in this app.
export function isEmail(str) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str.trim())
}

export function buildMailtoUrl(email, subject, body) {
  return `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// A payment username as typed or pasted: "@alice", " $alice " and
// "https://venmo.com/u/alice" all become "alice".
export function cleanHandle(str) {
  return str.trim()
    .replace(/^(https?:\/\/)?(www\.)?(venmo\.com\/(u\/)?|cash\.app\/)/i, '')
    .replace(/^[@$]+/, '')
    .replace(/[/?#].*$/, '')
    .trim()
}

export const venmoUrl = (handle, amount) =>
  `https://venmo.com/u/${encodeURIComponent(handle)}?txn=pay&amount=${amount}&note=Split%20Tank`

export const cashAppUrl = (handle, amount) =>
  `https://cash.app/$${encodeURIComponent(handle)}/${amount}`
