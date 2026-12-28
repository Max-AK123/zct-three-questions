// Checks the engine against made-up charts where the right answer is obvious.
// Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { RULES } from '../server/rules.js'
import { whoIsInControl, keyLevels, suggestWalls, approachAt, readLatestTouch, describeEvidence, smma, decimalsOf, formatPrice } from '../server/engine.js'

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

// One-minute candles from a list of closes. Each candle opens at the last close and is `wick` tall beyond its body.
function fromCloses(closes, wick = 0.05) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c
    return { t: i * MIN, o, h: Math.max(o, c) + wick, l: Math.min(o, c) - wick, c, ct: i * MIN + MIN - 1 }
  })
}
const line = (n, from, step) => Array.from({ length: n }, (_, i) => from + i * step)

// ---- Question 1 (1-minute closes against the 120 SMMA, the ZCT Momentum Screener's rule)
test('the SMMA starts as a plain average, then smooths', () => {
  assert.deepEqual(smma([1, 2, 3, 6], 3), [null, null, 2, (2 * 2 + 6) / 3])
})

test('held above the 120 SMMA for 2 hours with the 30 above the 120: bulls', () => {
  const c = whoIsInControl(fromCloses(line(500, 100, 0.05)), RULES, fmt)
  assert.equal(c.side, 'bulls')
  assert.ok(c.above >= 120 && c.fast > c.slow)
  assert.match(c.reason, /held above the 120 SMMA/)
})

test('held below it for 2 hours with the 30 below the 120: bears', () => {
  const c = whoIsInControl(fromCloses(line(500, 100, -0.05)), RULES, fmt)
  assert.equal(c.side, 'bears')
})

test('above the line for only an hour: nobody yet', () => {
  // Four hours sliding, then one hour of a sharp rise that carries price over the line.
  const closes = [...line(400, 100, -0.01), ...line(100, 96, 0.2)]
  const c = whoIsInControl(fromCloses(closes), RULES, fmt)
  assert.equal(c.side, 'nobody')
  assert.ok(c.above > 0 && c.above < 120)
  assert.match(c.reason, /It takes 2 hours/)
})

test('five closes in a row on the wrong side are forgiven, a sixth ends the hold', () => {
  const up = line(500, 100, 0.05)
  const dip = (n) => {
    const closes = up.slice()
    // n closes far under the line, 30 minutes ago, then straight back.
    for (let i = 0; i < n; i++) closes[470 - i] = 90
    return whoIsInControl(fromCloses(closes), RULES, fmt)
  }
  assert.equal(dip(5).side, 'bulls')
  const six = dip(6)
  assert.equal(six.side, 'nobody')
  assert.ok(six.above < 120)
})

test('crossing back and forth over the line: nobody', () => {
  const closes = Array.from({ length: 500 }, (_, i) => 100 + (Math.floor(i / 10) % 2 ? 1 : -1))
  assert.equal(whoIsInControl(fromCloses(closes), RULES, fmt).side, 'nobody')
})

test('too little history: nobody, and it says why', () => {
  const c = whoIsInControl(fromCloses(line(200, 100, 0.05)), RULES, fmt)
  assert.equal(c.side, 'nobody')
  assert.match(c.reason, /too little history/)
})

// ---- Question 2 (the previous finished 1-hour and 4-hour candles)
const bar = (t, len, h, l) => ({ t, o: l, h, l, c: h, ct: t + len - 1 })
const H1 = [bar(0, HOUR, 104, 101), bar(HOUR, HOUR, 106, 102), bar(2 * HOUR, HOUR, 999, 1)] // the last one is still forming
const H4 = [bar(-8 * HOUR, 4 * HOUR, 110, 95), bar(-4 * HOUR, 4 * HOUR, 108, 97), bar(0, 4 * HOUR, 999, 1)]
const AT = 2 * HOUR + 5 * MIN

test('the key levels are the previous finished candles, never the forming one', () => {
  const levels = keyLevels(H1, H4, AT)
  assert.deepEqual(levels.map((l) => [l.frame, l.edge, l.p]), [['4H', 'high', 108], ['4H', 'low', 97], ['1H', 'high', 106], ['1H', 'low', 102]])
})

test('bulls in control: the highs above price first, nearest first, then the lows', () => {
  const s = suggestWalls(keyLevels(H1, H4, AT), { side: 'bulls' }, 105, RULES, fmt)
  assert.deepEqual(s.map((w) => [w.p, w.kind]), [[106, 'resistance'], [108, 'resistance'], [102, 'support'], [97, 'support']])
  assert.equal(s[0].name, 'previous 1-hour high')
})

test('bears in control: the lows below price first. Nobody: the nearest each way', () => {
  const levels = keyLevels(H1, H4, AT)
  assert.deepEqual(suggestWalls(levels, { side: 'bears' }, 105, RULES, fmt).map((w) => w.p), [102, 97, 106, 108])
  assert.deepEqual(suggestWalls(levels, { side: 'nobody' }, 105, RULES, fmt).map((w) => w.p), [106, 102, 108, 97])
})

test('a bearish coin always gets the 1-hour and 4-hour lows, also once price is below them', () => {
  const levels = keyLevels(H1, H4, AT)
  const got = (price) => suggestWalls(levels, { side: 'bears' }, price, RULES, fmt).map((w) => [w.p, w.kind, w.broken])
  // Under the 1-hour low, above the 4-hour low: the low still ahead first, then the broken one, then the highs.
  assert.deepEqual(got(100), [[97, 'support', false], [102, 'resistance', true], [106, 'resistance', false], [108, 'resistance', false]])
  // Under both lows: both are still listed first, the nearest first, as broken levels now overhead.
  assert.deepEqual(got(96), [[97, 'resistance', true], [102, 'resistance', true], [106, 'resistance', false], [108, 'resistance', false]])
  assert.equal(suggestWalls(levels, { side: 'bears' }, 96, RULES, fmt)[1].name, 'previous 1-hour low, already broken')
})

test('a level price is already through stays in the list as broken, and two at one price are one', () => {
  const levels = keyLevels(H1, H4, AT)
  // Bulls, price above the 1-hour high: the 4-hour high is still ahead, the 1-hour high is broken and now support.
  assert.deepEqual(suggestWalls(levels, { side: 'bulls' }, 107, RULES, fmt).map((w) => [w.p, w.kind, w.broken]), [[108, 'resistance', false], [106, 'support', true], [102, 'support', false], [97, 'support', false]])
  const same = keyLevels([bar(0, HOUR, 108, 101), bar(HOUR, HOUR, 999, 1)], H4, HOUR + MIN)
  const s = suggestWalls(same, { side: 'bulls' }, 105, RULES, fmt)
  assert.deepEqual([s[0].p, s[0].name], [108, 'previous 4-hour and 1-hour high'])
})

// ---- Question 3 (the ZCT approach reading, 1-minute candles, the latest touch only)
const NOW = (n) => n * MIN + 30_000 // part-way through candle n, so candles 0..n-1 are finished
// Flat candles one unit tall, with some made taller: { index: height }.
const flat = (n, tall = {}) => Array.from({ length: n }, (_, i) => ({ t: i * MIN, o: 100, h: 100 + (tall[i] ?? 1), l: 100, c: 100, ct: i * MIN + MIN - 1 }))

test('the approach: biggest of the last 3 candles against the average of the 60 before them', () => {
  assert.equal(approachAt(flat(70), 69, RULES).ratio, 1)
  assert.equal(approachAt(flat(70), 69, RULES).kind, 'grind')
  const spike = approachAt(flat(70, { 68: 5 }), 69, RULES)
  assert.deepEqual([spike.ratio, spike.kind, spike.biggest, spike.from, spike.to], [5, 'spike', 68, 67, 69])
  assert.equal(approachAt(flat(70, { 67: 2.5 }), 69, RULES).kind, 'unclear')
  // The cut-offs: 1.5 is no longer a grind, 4 is already a spike.
  assert.equal(approachAt(flat(70, { 69: 1.5 }), 69, RULES).kind, 'unclear')
  assert.equal(approachAt(flat(70, { 69: 4 }), 69, RULES).kind, 'spike')
  // A big candle 4 back is part of "normal", not of the approach.
  assert.equal(approachAt(flat(70, { 66: 61 }), 69, RULES).ratio, 0.5)
  // Too few candles before it: no reading.
  assert.equal(approachAt(flat(62), 61, RULES), null)
  assert.ok(approachAt(flat(63), 62, RULES))
})

test('reads the latest touch, not an earlier one, and the approach before it', () => {
  // First touch of 125 is thrown back, price leaves, then grinds back and closes through twice.
  const m = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [130, 124.6], [131, 125.6], [132, 125.9], [133, 126]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(133))
  assert.equal(r.status, 'testing')
  assert.ok(r.start > 60, 'the touch read is the second one')
  assert.equal(r.outcome, 'holding')
  assert.equal(r.approach.kind, 'grind')
  // Read on the last finished candle before the one that reached the wall.
  assert.equal(r.approach.to, r.start - 1)
  const e = describeEvidence(r, RULES, fmt, () => '')
  assert.deepEqual([e.favours, e.verdict, e.answer, e.event], ['bulls', 'bulls', 'Evidence favours the bulls', 'Bulls broke through'])
})

test('a spike into the wall favours the side defending it', () => {
  // A steady climb, then one candle five times normal just before price gets to 125.
  const m = walk([[0, 110], [128, 118], [129, 124.4], [130, 124.6], [131, 125.2], [132, 125.3]], MIN, { 129: [118, 124.5, 117.9, 124.4] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(132))
  assert.equal(r.approach.kind, 'spike')
  assert.equal(r.approach.biggest, 129)
  assert.equal(describeEvidence(r, RULES, fmt, () => '').favours, 'bears')
})

test('the candle that reaches the wall is not part of the approach', () => {
  // A quiet grind, then the touch itself is one huge candle through the wall.
  const m = walk([[0, 110], [130, 124.2], [131, 130], [132, 130.2]], MIN)
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(132))
  assert.equal(r.start, 131)
  assert.equal(r.approach.kind, 'grind')
})

test('a key level is tested only after the candle that made it has finished', () => {
  // Price makes a high of 125.3 at candle 41, falls away, and has not been back.
  const m = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [130, 120], [131, 120]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  // As a wall drawn by hand, candle 41 is its latest touch. As a key level made by a candle that finished at minute 60, it has not been tested yet.
  assert.equal(readLatestTouch(m, 125.3, RULES, 1.2, NOW(131)).status, 'done')
  assert.equal(readLatestTouch(m, 125.3, RULES, 1.2, NOW(131), 60 * MIN).status, 'waiting')
  // Once price comes back to it, that touch is read.
  const back = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [130, 124.8], [131, 125.6], [132, 125.9]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  const r = readLatestTouch(back, 125.3, RULES, 1.2, NOW(132), 60 * MIN)
  assert.deepEqual([r.status, r.start, r.dir], ['testing', 131, 1])
})

test('bears grinding down into a wall: the evidence favours the bears', () => {
  const m = walk([[0, 140], [130, 125.4], [131, 124.8], [132, 124.7]], MIN)
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(132))
  assert.equal(r.dir, -1)
  assert.equal(describeEvidence(r, RULES, fmt, () => '').favours, 'bears')
})

test('a wick through that closes back, then moves away: last touch thrown back', () => {
  const m = walk([[0, 110], [40, 124.6], [41, 124.7], [60, 116], [61, 116]], MIN, { 41: [124.6, 125.3, 124.3, 124.7] })
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(61))
  assert.equal(r.status, 'done')
  assert.equal(r.outcome, 'thrown')
  // Only 40 candles came before this touch: too few to read the approach.
  assert.equal(r.approach.kind, 'unknown')
  assert.equal(describeEvidence(r, RULES, fmt, () => '10:41').verdict, 'none')
})

test('price far from the wall: waiting, with the approach as it stands', () => {
  const m = walk([[0, 110], [80, 115], [81, 115]], MIN)
  const r = readLatestTouch(m, 125, RULES, 1.2, NOW(81))
  assert.equal(r.status, 'waiting')
  assert.equal(r.current.kind, 'grind')
  assert.match(describeEvidence(r, RULES, fmt, () => '').reason, /approach right now: grind/)
})

test('prices print at the coin’s own precision', () => {
  assert.equal(decimalsOf(['79466.10', '79466.00']), 1)
  assert.equal(decimalsOf(['0.0039134', '0.0039100']), 7)
  assert.equal(formatPrice(79466.1, 1), '79,466.1')
})
