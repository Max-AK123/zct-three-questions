// A relay for viewers whose country blocks Binance futures: the page asks
// /api/binance for the coin list and this asks Binance from Frankfurt. Only
// the public requests the coin finder uses are allowed through. (Candles are
// not relayed: the answers come from /api/read.)
const ALLOWED = new Set(['ticker/24hr', 'exchangeInfo'])

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x')
  const path = url.searchParams.get('path')
  if (!ALLOWED.has(path)) return res.status(400).json({ error: 'not allowed' })
  url.searchParams.delete('path')
  try {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/${path}?${url.searchParams}`, { signal: AbortSignal.timeout(10_000) })
    res.setHeader('Cache-Control', 's-maxage=60')
    res.status(r.status).send(await r.text())
  } catch (e) {
    res.status(502).json({ error: 'Binance did not answer' })
  }
}
