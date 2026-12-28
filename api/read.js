// The three answers for one coin: /api/read?coin=BTC&tf=1m&wall=95000
// Fetches the candles, runs the engine here on the server, and sends the page
// only what it shows. The rules (server/rules.js) and the calculations
// (server/engine.js) never go to the browser.
import { loadAll } from '../server/market.js'
import { parse, view } from '../server/read.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' })
  let ask
  try {
    ask = parse(new URL(req.url, 'http://x').searchParams)
  } catch (e) {
    return res.status(400).json({ error: e.message })
  }
  try {
    const data = await loadAll(ask.symbol, ask.tf)
    const body = view({ ...ask, ...data })
    res.setHeader('Cache-Control', 's-maxage=3')
    res.status(200).json(body)
  } catch (e) {
    if (e.status === 400) return res.status(404).json({ error: 'Binance has no coin by that name' })
    if (e.status === 429 || e.status === 418) return res.status(503).json({ error: 'Binance is busy' })
    res.status(502).json({ error: 'Binance did not answer' })
  }
}
