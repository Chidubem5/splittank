// api/context.js — Vercel serverless function
//
// Tells the page which country this visit comes from, so it can start in the
// right currency and units. Vercel works the country out from the IP address and
// adds it as a header, so there is no location prompt. Nothing is stored, and the
// answer is never cached because it differs for every visitor.
//
// Response: { country: "NG" }, or { country: null } when Vercel can't tell.

export default function handler(req, res) {
  const country = req.headers['x-vercel-ip-country']
  res.setHeader('Cache-Control', 'private, no-store')
  res.status(200).json({ country: /^[A-Z]{2}$/.test(country ?? '') ? country : null })
}
