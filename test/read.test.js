// Checks the server side: the reading the page gets, what is kept back from
// it, and the candle store. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse, view } from '../server/read.js'
import { loadAll, topUp, reset } from '../server/market.js'

const MIN = 60_000
const HOUR = 60 * MIN
const T0 = 480_000 * HOUR // a 4-hour boundary

// Binance's kline row, prices as text the way the exchange sends them.
const kline = (t, step, o, h, l, c) => [t, o.toFixed(2), h.toFixed(2), l.toFixed(2), c.toFixed(2), '1', t + step - 1]

// 401 one-minute candles climbing 0.1 a minute from 100, each the same small size. The last one is still forming.
const minute = Array.from({ length: 401 }, (_, i) => {
  const o = 100 + (i - 1) * 0.1
  const c = 100 + i * 0.1
  return kline(T0 + i * MIN, MIN, o, c + 0.05, o - 0.05, c)
})
const now = T0 + 400 * MIN + 30_000
// The previous finished 1-hour candle ran 130 to 136; the previous finished 4-hour candle has its high still above price.
const hour1 = [kline(T0 + 4 * HOUR, HOUR, 124, 130, 123.9, 130), kline(T0 + 5 * HOUR, HOUR, 130, 136, 129.9, 136), kline(T0 + 6 * HOUR, HOUR, 136, 140.1, 135.9, 140)]
const hour4 = [kline(T0 - 4 * HOUR, 4 * HOUR, 90, 101, 89, 100), kline(T0, 4 * HOUR, 100, 150, 99, 124), kline(T0 + 4 * HOUR, 4 * HOUR, 124, 140.1, 123.9, 140)]
const base = { symbol: 'TESTUSDT', minute, hour1, hour4, now }

test('the reading carries the three answers and what the charts draw', () => {
  const v = view({ ...base, wall: 138 })
  assert.equal(v.control.side, 'bulls')
  assert.equal(v.control.answer, 'Bulls in control')
  assert.equal(v.onMinutes, true)
  assert.equal(v.candles.length, 401)
  assert.equal(v.candles[0].length, 5)
  assert.equal(v.picture.length, 240)
  // Who's in control: the answer only. No reason, no lines, nothing about how it is worked out.
  assert.deepEqual(v.control, { side: 'bulls', answer: 'Bulls in control', reason: '' })
  // Price is already above the previous 1-hour high (136): it stays in the list, marked as broken.
  assert.deepEqual(v.suggestions.map((w) => [w.p, w.kind, w.broken]), [[150, 'resistance', false], [136, 'support', true], [129.9, 'support', false], [99, 'support', false]])
  // The climb reached 138 on small steady candles (a grind). The first candle there wicked through and closed
  // back on the wall, the next ones closed through it and price moved away.
  assert.equal(v.read.status, 'done')
  assert.match(v.evidence.answer, /^Last touch \(\{\{\d+\}\}\): evidence favours the bulls$/)
  assert.equal(v.evidence.verdict, 'bulls')
  assert.equal(v.evidence.event, 'Bulls broke through')
  assert.match(v.evidence.approach, /^Grind, 1\.0x normal$/)
  // On the chart: only the two closes through the wall (minutes 381 and 382), highlighted, the second one labelled.
  // No mark for reaching the wall, for the wick thrown back, or for the grind.
  const confirmed = [T0 + 381 * MIN, T0 + 382 * MIN]
  assert.deepEqual(v.read.marks.map((m) => [m.t, m.text]), [[confirmed[0], ''], [confirmed[1], 'Entry trigger confirmed']])
  assert.deepEqual(v.read.shade, confirmed)
  assert.ok(v.read.marks.every((m) => m.position === 'aboveBar' && m.shape === 'circle' && m.tone === 'confirmed'))
})

test('price at the wall with no two closes through it yet: nothing is marked on the chart', () => {
  // The wall is where the forming candle trades: reached, but not confirmed.
  const v = view({ ...base, wall: 139.93 })
  assert.equal(v.read.status, 'testing')
  assert.deepEqual(v.read.marks, [])
  assert.deepEqual(v.read.shade, [])
})

test('two closes through, then price falls back and leaves: the closes stay marked, and the words say it was lost', () => {
  // Climb to 138.2 by minute 382 (two closes above 138), then fall 0.1 a minute.
  const turned = Array.from({ length: 401 }, (_, i) => {
    const at = (n) => (n <= 382 ? 100 + n * 0.1 : 138.2 - (n - 382) * 0.1)
    const o = at(i - 1)
    const c = at(i)
    return kline(T0 + i * MIN, MIN, o, Math.max(o, c) + 0.05, Math.min(o, c) - 0.05, c)
  })
  const v = view({ ...base, minute: turned, wall: 138 })
  assert.equal(v.read.status, 'done')
  assert.equal(v.read.outcome, 'lost')
  assert.equal(v.evidence.event, 'Bulls broke through, then lost it')
  assert.deepEqual(v.read.marks.map((m) => [m.t, m.text]), [[T0 + 381 * MIN, ''], [T0 + 382 * MIN, 'Entry trigger confirmed']])
})

test('no wall: answers one and two only', () => {
  const v = view(base)
  assert.equal(v.wall, null)
  assert.equal(v.read, null)
  assert.equal(v.evidence, null)
})

test('another timeframe on screen: its candles are sent, the answers still come from 1-minute candles', () => {
  const shown = Array.from({ length: 30 }, (_, i) => kline(T0 + i * 15 * MIN, 15 * MIN, 100 + i, 101.6 + i, 99.9 + i, 101.5 + i))
  const v = view({ ...base, tf: '15m', shown, wall: 138 })
  assert.equal(v.onMinutes, false)
  assert.equal(v.candles.length, 30)
  assert.equal(v.control.side, 'bulls')
  assert.equal(v.read.status, 'done')
  assert.deepEqual(v.read.marks, [])
})

test('the rules stay on the server: not in the reading, not in the page files', () => {
  const sent = JSON.stringify(view({ ...base, wall: 138 }))
  const secret = /slowLength|fastLength|holdMinutes|graceCloses|minCandles|recentCandles|averageCandles|grindBelow|spikeFrom|closesThrough|resetSize/
  assert.doesNotMatch(sent, secret)
  assert.doesNotMatch(sent, /forgiven|times normal is|of the 60 before|SMMA|moving average|held (above|below)/i)
  const dir = fileURLToPath(new URL('../public/', import.meta.url))
  const files = readdirSync(dir).filter((f) => /\.(js|html)$/.test(f))
  assert.ok(files.includes('app.js') && !files.includes('engine.js') && !files.includes('rules.js'))
  for (const f of files) {
    const text = readFileSync(dir + f, 'utf8')
    assert.doesNotMatch(text, secret, f)
    assert.doesNotMatch(text, /SMMA|moving average/i, f)
    assert.doesNotMatch(text, /engine\.js'|rules\.js'|\.\.\/server/, f)
  }
})

test('what the page asks for is checked', () => {
  const ask = (s) => parse(new URLSearchParams(s))
  assert.deepEqual(ask('coin=btc&tf=15m&wall=95000.5'), { symbol: 'BTCUSDT', tf: '15m', wall: 95000.5 })
  assert.deepEqual(ask('coin=1000PEPEUSDT'), { symbol: '1000PEPEUSDT', tf: '1m', wall: null })
  assert.throws(() => ask('coin=BTC/../x'), /coin/)
  assert.throws(() => ask(''), /coin/)
  assert.throws(() => ask('coin=BTC&tf=3m'), /timeframe/)
  assert.throws(() => ask('coin=BTC&wall=abc'), /wall/)
  assert.throws(() => ask('coin=BTC&wall=-5'), /wall/)
})

// ---- The candle store

// A pretend Binance: candles for any interval ending at the clock's time. The forming candle's close moves with the clock.
function pretend(clock, { busy = () => false } = {}) {
  const calls = []
  const STEP = { '1m': MIN, '1h': HOUR, '4h': 4 * HOUR }
  const rows = (interval, limit) => {
    const step = STEP[interval]
    const lastOpen = Math.floor(clock.now / step) * step
    return Array.from({ length: limit }, (_, i) => {
      const t = lastOpen - (limit - 1 - i) * step
      return [t, '1', '2', '0.5', t === lastOpen ? String(clock.now) : String(t), '1', t + step - 1]
    })
  }
  const fetcher = async (url) => {
    const u = new URL(url)
    const call = { host: u.host, interval: u.searchParams.get('interval'), limit: +u.searchParams.get('limit') }
    calls.push(call)
    if (busy(call)) return { ok: false, status: 429 }
    return { ok: true, status: 200, json: async () => rows(call.interval, call.limit) }
  }
  return { calls, fetcher, rows }
}

test('a loaded coin is topped up with its newest candles, not fetched whole again', async () => {
  reset()
  const clock = { now: T0 + 500 * MIN + 20_000 }
  const b = pretend(clock)
  const io = { fetcher: b.fetcher, now: () => clock.now, only: undefined }
  const first = await loadAll('TESTUSDT', '1m', io)
  assert.equal(first.source, 'Binance futures')
  assert.deepEqual(b.calls.map((c) => [c.interval, c.limit]).sort(), [['1h', 3], ['1m', 1000], ['4h', 3]])
  assert.equal(first.shown, null)

  // One second later: still fresh, nothing is asked.
  clock.now += 1_000
  await loadAll('TESTUSDT', '1m', io)
  assert.equal(b.calls.length, 3)

  // Two and a half minutes later: only the newest few 1-minute candles are asked for, and the key level candles again.
  clock.now += 150_000
  const later = await loadAll('TESTUSDT', '1m', io)
  assert.deepEqual(b.calls.slice(3).map((c) => [c.interval, c.limit]).sort(), [['1h', 2], ['1m', 4], ['4h', 2]])
  assert.deepEqual(later.minute, b.rows('1m', 1000))
  assert.deepEqual(later.hour1, b.rows('1h', 3))

  // After a long gap the coin is fetched whole.
  clock.now += 3 * HOUR
  const whole = await loadAll('TESTUSDT', '1m', io)
  assert.ok(b.calls.slice(6).some((c) => c.interval === '1m' && c.limit === 1000))
  assert.deepEqual(whole.minute, b.rows('1m', 1000))
})

test('candles that do not join up are not stitched together', () => {
  const have = [[0], [60], [120]]
  assert.deepEqual(topUp(have, [[120, 'new'], [180]], 3), [[60], [120, 'new'], [180]])
  assert.equal(topUp(have, [[180], [240]], 3), null)
  assert.equal(topUp(have, [], 3), null)
})

test('when Binance futures says too many requests, spot answers and futures is left alone for a while', async () => {
  reset()
  const clock = { now: T0 + 500 * MIN }
  const b = pretend(clock, { busy: (c) => c.host === 'fapi.binance.com' })
  const io = { fetcher: b.fetcher, now: () => clock.now, only: undefined }
  const first = await loadAll('TESTUSDT', '1m', io)
  assert.equal(first.source, 'Binance spot')
  const asked = b.calls.filter((c) => c.host === 'fapi.binance.com').length
  assert.ok(asked >= 1)
  clock.now += 20_000
  await loadAll('TESTUSDT', '1m', io)
  assert.equal(b.calls.filter((c) => c.host === 'fapi.binance.com').length, asked)
  reset()
})
