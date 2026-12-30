import { afterEach, describe, it, expect, vi } from 'vitest'
import context from '../api/context'
import middleware from '../middleware'

describe('api/context', () => {
  const ask = headers => {
    const out = { headers: {} }
    const res = { setHeader: (k, v) => { out.headers[k] = v }, status: code => { out.code = code; return res }, json: body => { out.body = body } }
    context({ headers }, res)
    return out
  }

  it('returns the country and is never cached', () => {
    expect(ask({ 'x-vercel-ip-country': 'NG' })).toEqual({ code: 200, body: { country: 'NG' }, headers: { 'Cache-Control': 'private, no-store' } })
  })

  it('returns null when the country is unknown', () => {
    expect(ask({}).body).toEqual({ country: null })
    expect(ask({ 'x-vercel-ip-country': '<b>' }).body).toEqual({ country: null })
  })
})

describe('link previews', () => {
  const title = async query => {
    const res = middleware(new Request(`https://splittank.com/${query}`, { headers: { 'user-agent': 'WhatsApp/2.0' } }))
    const html = await res.text()
    return [html.match(/<title>(.*)<\/title>/)[1], html.match(/name="description" content="(.*?)">/)[1]].map(s => s.replace(/\u00a0/g, ' '))
  }

  it('keeps old links in dollars and miles', async () => {
    const [t, d] = await title('?m=448.8&p=2&pp=33.62')
    expect(t).toBe('$33.62/person — Split Tank')
    expect(d).toContain('Each person owes $33.62 on a 448.8-mile trip.')
  })

  it('uses the currency and units of the trip', async () => {
    const [t, d] = await title('?cc=NG&cur=NGN&un=metric&m=150&pp=7300.00')
    expect(t).toBe('₦7,300.00/person — Split Tank')
    expect(d).toContain('on a 150.0 km trip')
  })

  it('shows the share in the totals currency when it was converted', async () => {
    expect((await title('?cc=NG&cur=NGN&tc=USD&un=metric&m=150&tx=0.000672&pp=4.91'))[0]).toBe('$4.91/person — Split Tank')
  })

  describe('a link whose rate came from Mansa', () => {
    const link = '?cc=NG&cur=NGN&tc=USD&un=metric&m=150&tx=0.000672&rk=street&rs=mansa&ra=2026-12-28T17:07:00Z&pp=4.91'
    afterEach(() => vi.useRealTimers())
    const at = time => vi.useFakeTimers({ now: Date.parse(time), toFake: ['Date'] })

    it('shows the amount just under 24 hours after the rate was read', async () => {
      at('2026-12-29T17:06:00Z')
      expect((await title(link))[0]).toBe('$4.91/person — Split Tank')
    })

    it('shows no amount once 24 hours have passed, or with no time', async () => {
      at('2026-12-29T17:08:00Z')
      expect((await title(link))[0]).toBe('Split Tank: Split Gas Costs on Any Road Trip')
      expect((await title(link.replace('&ra=2026-12-28T17:07:00Z', '')))[0]).toBe('Split Tank: Split Gas Costs on Any Road Trip')
    })

    it('never expires an official rate', async () => {
      at('2027-06-01T00:00:00Z')
      expect((await title('?cc=NG&cur=NGN&tc=USD&un=metric&m=150&tx=0.000714&rk=official&pp=5.21'))[0]).toBe('$5.21/person — Split Tank')
    })
  })

  it('ignores a made-up currency or units', async () => {
    expect((await title('?cur=%3Cb%3E&un=parsecs&m=150&pp=5'))[0]).toBe('$5.00/person — Split Tank')
  })
})
