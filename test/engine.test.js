// Checks the engine against made-up charts where the right answer is obvious.
// Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { RULES } from '../rules.js'
import { whoIsInControl, readLatestTouch, suggestWalls, decimalsOf, formatPrice } from '../engine.js'

const HOUR = 3_600_000
const MIN = 60_000
const fmt = (p) => formatPrice(p, 2)

// Candles that walk between the given points. Each candle is small and steady
// unless `custom` overrides it: { index: [open, high, low, close] }.
function walk(points, step, custom = {}) {
  const out = []
  let prev = points[0][1]
  for (let i = 0; i <= points[points.length - 1][0]; i++) {
    let j = 0
    while (points[j + 1][0] < i) j++
    const [i0, p0] = points[j]
    const [i1, p1] = points[j + 1]
    const target = p0 + ((p1 - p0) * (i - i0)) / Math.max(1, i1 - i0)
    let [o, h, l, c] = [prev, Math.max(prev, target) + 0.4, Math.min(prev, target) - 0.4, target]
    if (custom[i]) [o, h, l, c] = custom[i]
    out.push({ t: i * step, o, h, l, c, ct: i * step + step - 1 })
    prev = c
  }
  return out
}

// ---- Question 1 (1-hour candles)
test('higher highs and higher lows: bulls', () => {
  const h = walk([[0, 100], [20, 110], [35, 104], [55, 116], [70, 110], [90, 122], [100, 119]], HOUR)
  const c = whoIsInControl(h, RULES, 119, fmt)
  assert.equal(c.side, 'bulls')
  assert.equal(c.guard.p, c.l2.p)
})

test('lower highs and lower lows: bears', () => {
  const h = walk([[0, 130], [20, 120], [35, 126], [55, 114], [70, 120], [90, 108], [100, 111]], HOUR)
  assert.equal(whoIsInControl(h, RULES, 111, fmt).side, 'bears')
})

test('same highs, rising lows: nobody (a range)', () => {
  const h = walk([[0, 100], [20, 120], [35, 104], [55, 120], [70, 108], [90, 120], [100, 114]], HOUR)
  assert.equal(whoIsInControl(h, RULES, 114, fmt).side, 'nobody')
})

test('bulls lose control below the last higher low', () => {
  const h = walk([[0, 100], [20, 110], [35, 104], [55, 116], [70, 110], [90, 122], [100, 119]], HOUR)
  const c = whoIsInControl(h, RULES, 105, fmt)
  assert.equal(c.side, 'nobody')
})

test('suggested walls: nearest high above first when the bulls are in control', () => {
  const h = walk([[0, 100], [20, 130], [35, 104], [55, 125], [70, 110], [90, 120], [100, 116]], HOUR)
  const c = whoIsInControl(h, RULES, 116, fmt)
  const s = suggestWalls(c, 116, RULES, fmt)
  assert.ok(s.length >= 1)
  if (c.side !== 'bears') assert.equal(s[0].kind, 'resistance')
})

// ---- Question 3 (1-minute candles, the latest touch only)
const NOW = (n) => n * MIN + 30_000 // part-way through candle n, so candles 0..n-1 are finished

test('reads the latest touch, not an earlier one', () => {
  // First touch of 125 is thrown back, price leaves, then grinds back and closes through twice.
  const m = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [130, 124.6], [131, 125.6], [132, 125.9], [133, 126]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(133))
  assert.equal(r.status, 'testing')
  assert.ok(r.start > 60, 'the touch read is the second one')
  assert.equal(r.outcome, 'holding')
  assert.equal(r.approach.kind, 'grind')
})

test('a wick through that closes back, then moves away: last touch thrown back', () => {
  const m = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [61, 116]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(61))
  assert.equal(r.status, 'done')
  assert.equal(r.outcome, 'thrown')
})

test('one huge candle into the wall: a sprint', () => {
  const m = walk([[0, 110], [38, 118], [40, 124.6], [41, 125.6], [42, 125.9], [43, 126]], MIN, { 39: [118, 124.4, 117.9, 124.2] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(43))
  assert.equal(r.approach.kind, 'sprint')
})

test('price far from the wall: waiting', () => {
  const m = walk([[0, 110], [40, 115], [41, 115]], MIN)
  assert.equal(readLatestTouch(m, 125, RULES, 1.2, NOW(41)).status, 'waiting')
})

test('prices print at the coin’s own precision', () => {
  assert.equal(decimalsOf(['79466.10', '79466.00']), 1)
  assert.equal(decimalsOf(['0.0039134', '0.0039100']), 7)
  assert.equal(formatPrice(79466.1, 1), '79,466.1')
})
