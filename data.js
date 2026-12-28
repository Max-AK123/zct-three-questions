// MARKET DATA
//
// Candles and the coin list come straight from Binance, in the viewer's own
// browser. Binance futures first. If the viewer's country blocks it, the same
// request goes through our own relay (api/binance.js, when the site is on
// Vercel), and last of all to Binance spot.

const SOURCES = [
  { name: 'Binance futures', url: (path, q) => `https://fapi.binance.com/fapi/v1/${path}?${q}` },
  { name: 'Binance futures', url: (path, q) => `/api/binance?path=${path}&${q}` },
  { name: 'Binance spot', url: (path, q) => `https://data-api.binance.vision/api/v3/${path}?${q}`, spot: true },
]

let chosen = null

async function get(source, path, q) {
  const res = await fetch(source.url(path, q), { cache: 'no-store' })
  if (!res.ok) throw new Error(`${source.name} answered ${res.status}`)
  return res.json()
}

// The first source that answers is used for the rest of the visit.
async function ask(path, q) {
  if (chosen) {
    try {
      return await get(chosen, path, q)
    } catch (e) {
      /* fall through and try the others */
    }
  }
  let last
  for (const s of SOURCES) {
    if (s === chosen) continue
    try {
      const data = await get(s, path, q)
      chosen = s
      return data
    } catch (e) {
      last = e
    }
  }
  throw last || new Error('No market data source answered')
}

export function sourceName() {
  return chosen ? chosen.name : 'Binance'
}

const STABLE = new Set(['USDC', 'FDUSD', 'TUSD', 'BUSD', 'USDP', 'DAI', 'EUR', 'USDE', 'XUSD', 'BFUSD'])

/** Every crypto coin trading against USDT, most traded first: [{ symbol, base, volume, change, price }]. */
export async function coins() {
  const rows = await ask('ticker/24hr', '')
  // Binance futures also lists stocks, gold and the like: keep the crypto perpetuals only.
  let crypto = null
  if (!chosen.spot) {
    try {
      const info = await ask('exchangeInfo', '')
      crypto = new Set(info.symbols.filter((s) => s.contractType === 'PERPETUAL' && s.underlyingType === 'COIN' && s.status === 'TRADING').map((s) => s.symbol))
      if (!crypto.size) crypto = null
    } catch (e) {
      /* no list: show everything rather than nothing */
    }
  }
  return rows
    .filter((r) => r.symbol.endsWith('USDT') && +r.quoteVolume > 0 && +r.count > 0 && (!crypto || crypto.has(r.symbol)))
    .map((r) => ({ symbol: r.symbol, base: r.symbol.slice(0, -4), volume: +r.quoteVolume, change: +r.priceChangePercent, price: r.lastPrice }))
    .filter((r) => !STABLE.has(r.base))
    .sort((a, b) => b.volume - a.volume)
}

export function candles(symbol, interval, limit) {
  return ask('klines', `symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`)
}
