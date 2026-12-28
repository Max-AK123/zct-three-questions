// MARKET DATA, ON THE SERVER
//
// Fetches the candles the three answers are read from: Binance futures first,
// Binance spot if futures does not answer. Many viewers watch the same coins,
// so candles are kept in memory for a few seconds and shared, and a coin that
// is already loaded is topped up with its newest few candles instead of being
// fetched whole again. That keeps the load on Binance small.

const SOURCES = [
  { name: 'Binance futures', url: (q) => `https://fapi.binance.com/fapi/v1/klines?${q}` },
  { name: 'Binance spot', url: (q) => `https://data-api.binance.vision/api/v3/klines?${q}` },
]

const STEP = { '1m': 60_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000 }
// Candles for a chart: how many, and how long a copy stays fresh.
const CHART_CANDLES = 1000
const CHART_FRESH_MS = 3_000
// The last few 1-hour and 4-hour candles, for the key levels.
const LEVEL_CANDLES = 3
const LEVEL_FRESH_MS = 15_000
// A top-up asks for at most this many candles (under 100 is Binance's cheapest request).
const TOP_UP_MOST = 99
// Copies nobody has asked for in this long are dropped.
const KEEP_MS = 10 * 60_000
// After Binance says "too many requests", that source is left alone for this long.
const COOL_OFF_MS = 60_000

const cache = new Map() // key -> { at, used, rows, pending }
const resting = new Map() // source name -> time it may be asked again

/** Forget everything (for the tests). */
export function reset() {
  cache.clear()
  resting.clear()
}

async function klines(source, symbol, interval, limit, { fetcher, now }) {
  if ((resting.get(source.name) || 0) > now()) throw Object.assign(new Error(`${source.name} is resting`), { status: 429 })
  const q = `symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`
  const res = await fetcher(source.url(q), { signal: AbortSignal.timeout(8_000) })
  if (res.status === 429 || res.status === 418) resting.set(source.name, now() + COOL_OFF_MS)
  if (!res.ok) throw Object.assign(new Error(`${source.name} answered ${res.status}`), { status: res.status })
  const rows = await res.json()
  if (!Array.isArray(rows)) throw Object.assign(new Error(`${source.name} sent no candles`), { status: 502 })
  return rows
}

/** Old candles with the newest few laid over them. Null when they do not join up. */
export function topUp(have, tail, limit) {
  if (!tail.length || tail[0][0] > have[have.length - 1][0]) return null
  const kept = have.filter((k) => k[0] < tail[0][0])
  return [...kept, ...tail].slice(-limit)
}

async function series(source, symbol, interval, limit, freshMs, io) {
  const key = `${source.name}|${symbol}|${interval}|${limit}`
  let e = cache.get(key)
  if (!e) cache.set(key, (e = { at: 0, used: 0, rows: null, pending: null }))
  e.used = io.now()
  if (e.rows && io.now() - e.at < freshMs) return e.rows
  if (e.pending) return e.pending
  e.pending = (async () => {
    try {
      let rows = null
      if (e.rows && e.rows.length) {
        // The newest candle we hold was still forming when it was fetched, so it is asked for again.
        const missing = Math.floor((io.now() - e.rows[e.rows.length - 1][0]) / STEP[interval])
        const need = Math.max(missing, 0) + 2
        if (need <= Math.min(TOP_UP_MOST, limit)) rows = topUp(e.rows, await klines(source, symbol, interval, need, io), limit)
      }
      if (!rows) rows = await klines(source, symbol, interval, limit, io)
      e.rows = rows
      e.at = io.now()
      return rows
    } finally {
      e.pending = null
    }
  })()
  return e.pending
}

function tidy(now) {
  for (const [key, e] of cache) if (!e.pending && now - e.used > KEEP_MS) cache.delete(key)
}

/**
 * Everything one reading needs: { source, minute, hour1, hour4, shown }.
 * `shown` is the chart on screen when it is not the 1-minute one, else null.
 * All of it comes from the same source.
 */
export async function loadAll(symbol, tf, { fetcher = fetch, now = Date.now, only = process.env.TQ_SOURCE } = {}) {
  const io = { fetcher, now }
  const sources = only === 'spot' ? SOURCES.slice(1) : SOURCES
  let last
  for (const s of sources) {
    try {
      const [minute, hour1, hour4, shown] = await Promise.all([
        series(s, symbol, '1m', CHART_CANDLES, CHART_FRESH_MS, io),
        series(s, symbol, '1h', LEVEL_CANDLES, LEVEL_FRESH_MS, io),
        series(s, symbol, '4h', LEVEL_CANDLES, LEVEL_FRESH_MS, io),
        tf === '1m' ? null : series(s, symbol, tf, CHART_CANDLES, CHART_FRESH_MS, io),
      ])
      tidy(now())
      return { source: s.name, minute, hour1, hour4, shown }
    } catch (e) {
      last = e
    }
  }
  tidy(now())
  throw last || new Error('No market data source answered')
}
