// api/rates.js — first look at the keyed sources (preview only for now)
import { exchangeRateApi, mansa } from '../lib/rateSources.js'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (process.env.VERCEL_ENV === 'production') return res.status(404).end()
  const { EXCHANGERATE_API_KEY, MANSA_API_KEY } = process.env
  const attempt = async (key, read) => { try { return key ? await read(key) : 'no key' } catch (e) { return `failed: ${e.message}` } }
  const [official, street] = await Promise.all([attempt(EXCHANGERATE_API_KEY, exchangeRateApi), attempt(MANSA_API_KEY, mansa)])
  res.status(200).json({
    keys: { exchangeRateApi: Boolean(EXCHANGERATE_API_KEY), mansa: Boolean(MANSA_API_KEY) },
    exchangeRateApi: typeof official === 'string' ? official : { count: Object.keys(official).length, NGN: official.NGN, EUR: official.EUR },
    mansa: typeof street === 'string' ? street : { ...street, data: Array.isArray(street.data) ? { count: street.data.length, codes: street.data.map(r => Object.values(r)[0]), first: street.data.slice(0, 1), NGN: street.data.filter(r => JSON.stringify(r).includes('NGN')) } : street.data },
  })
}
