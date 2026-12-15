// number.js — parsing for values that only make sense above zero.

// "150" → 150; "", "abc", "0", "-5" and Infinity → null.
export function positive(value) {
  const n = parseFloat(value)
  return Number.isFinite(n) && n > 0 ? n : null
}
