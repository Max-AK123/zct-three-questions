// THE ENGINE
//
// Answers the three questions from candles. Pure calculations: no network, no
// page. Every number comes from rules.js. The page (app.js) draws what this
// returns; the tests (test/engine.test.js) check it.
//
// A candle here is { t, o, h, l, c, ct }: open and close time in milliseconds,
// and the four prices as numbers.

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Binance's kline array -> a candle. */
export function toCandle(k) {
  return { t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], ct: +k[6] }
}

/** How many decimals the exchange prints for this coin, read from its price text. */
export function decimalsOf(texts) {
  let d = 0
  for (const s of texts) {
    const t = String(s)
    if (!t.includes('.')) continue
    d = Math.max(d, t.split('.')[1].replace(/0+$/, '').length)
  }
  return Math.min(d, 8)
}

/** 79466.1 -> "79,466.1" at the coin's own precision. */
export function formatPrice(p, decimals) {
  if (!Number.isFinite(p)) return ''
  return p.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

const size = (k) => k.h - k.l

export function averageSize(candles, n) {
  const from = Math.max(0, candles.length - n)
  let sum = 0
  for (let i = from; i < candles.length; i++) sum += size(candles[i])
  return candles.length - from ? sum / (candles.length - from) : 0
}

// ---------------------------------------------------------------------------
// Question 1: who's in control? (1-hour chart)
// ---------------------------------------------------------------------------

/**
 * The highs and lows. A turn only counts once price has moved away from it by
 * at least `away` (a price distance). The list always goes high, low, high, low.
 * `live` is the current leg's extreme, which isn't a confirmed turn yet.
 */
export function findSwings(candles, away) {
  const swings = []
  if (!candles.length) return { swings, live: null }
  let dir = 1
  let ext = { i: 0, t: candles[0].t, p: candles[0].h, type: 'high' }
  for (let i = 1; i < candles.length; i++) {
    const k = candles[i]
    if (dir === 1) {
      if (k.h >= ext.p) ext = { i, t: k.t, p: k.h, type: 'high' }
      else if (k.l <= ext.p - away) {
        swings.push(ext)
        dir = -1
        ext = { i, t: k.t, p: k.l, type: 'low' }
      }
    } else {
      if (k.l <= ext.p) ext = { i, t: k.t, p: k.l, type: 'low' }
      else if (k.h >= ext.p + away) {
        swings.push(ext)
        dir = 1
        ext = { i, t: k.t, p: k.h, type: 'high' }
      }
    }
  }
  // The very first point is where the data starts, not a real turn.
  if (swings.length && swings[0].i === 0) swings.shift()
  return { swings, live: ext }
}

function compare(a, b, same) {
  if (b - a > same) return 'higher'
  if (a - b > same) return 'lower'
  return 'same'
}

/** hour: finished 1-hour candles. price: the live price. */
export function whoIsInControl(hour, R, price, fmt, label = '1-hour') {
  const look = hour.slice(-R.control.lookbackCandles)
  const avg = averageSize(look, 100)
  const { swings } = findSwings(look, R.control.swingSize * avg)
  const same = R.control.sameSize * avg
  // Name each turn against the last one of its kind.
  const last = {}
  for (const s of swings) {
    const before = last[s.type]
    const c = before ? compare(before.p, s.p, same) : null
    s.tag = !c ? (s.type === 'high' ? 'H' : 'L') : c === 'same' ? 'Same' : s.type === 'high' ? (c === 'higher' ? 'HH' : 'LH') : c === 'higher' ? 'HL' : 'LL'
    last[s.type] = s
  }
  const highs = swings.filter((s) => s.type === 'high')
  const lows = swings.filter((s) => s.type === 'low')
  const base = { swings, avg }
  if (highs.length < 2 || lows.length < 2) {
    return { ...base, side: 'nobody', answer: 'Nobody in control', reason: 'Not enough clear highs and lows yet.', why: `There are not two clear highs and two clear lows on the ${label} yet, so there is no trend to read.` }
  }
  const [h1, h2] = highs.slice(-2)
  const [l1, l2] = lows.slice(-2)
  const hs = compare(h1.p, h2.p, same)
  const ls = compare(l1.p, l2.p, same)
  const pair = { h1, h2, l1, l2 }
  const word = { higher: 'higher', lower: 'lower', same: 'the same' }

  if (hs === 'higher' && ls === 'higher' && price >= l2.p) {
    return {
      ...base, ...pair, side: 'bulls', guard: l2, answer: 'Bulls in control', reason: `Higher highs and higher lows on the ${label}.`,
      why: `Highs ${fmt(h1.p)} then ${fmt(h2.p)}, lows ${fmt(l1.p)} then ${fmt(l2.p)}. Each push gets further. Below ${fmt(l2.p)}, the bulls lose control.`,
    }
  }
  if (hs === 'lower' && ls === 'lower' && price <= h2.p) {
    return {
      ...base, ...pair, side: 'bears', guard: h2, answer: 'Bears in control', reason: `Lower highs and lower lows on the ${label}.`,
      why: `Lows ${fmt(l1.p)} then ${fmt(l2.p)}, highs ${fmt(h1.p)} then ${fmt(h2.p)}. Each push gets further. Above ${fmt(h2.p)}, the bears lose control.`,
    }
  }
  if (hs === 'higher' && ls === 'higher') {
    return { ...base, ...pair, side: 'nobody', answer: 'Nobody in control', reason: `The bulls just lost their last higher low (${fmt(l2.p)}).`, why: 'They were making higher highs and higher lows, but price has dropped below the last higher low.' }
  }
  if (hs === 'lower' && ls === 'lower') {
    return { ...base, ...pair, side: 'nobody', answer: 'Nobody in control', reason: `The bears just lost their last lower high (${fmt(h2.p)}).`, why: 'They were making lower highs and lower lows, but price has pushed above the last lower high.' }
  }
  return {
    ...base, ...pair, side: 'nobody', answer: 'Nobody in control', reason: `Highs ${word[hs]}, lows ${word[ls]}: a range.`,
    why: `Highs ${fmt(h1.p)} then ${fmt(h2.p)}, lows ${fmt(l1.p)} then ${fmt(l2.p)}. Neither side is consistently getting further.`,
  }
}

// ---------------------------------------------------------------------------
// Question 2: where will it be tested? (you choose; these are suggestions)
// ---------------------------------------------------------------------------

/** The nearest 1-hour highs above price and lows below it, in the direction of control first. */
export function suggestWalls(control, price, R, fmt) {
  const same = R.control.sameSize * control.avg
  const above = control.swings.filter((s) => s.type === 'high' && s.p > price).sort((a, b) => a.p - b.p)
  const below = control.swings.filter((s) => s.type === 'low' && s.p < price).sort((a, b) => b.p - a.p)
  const pick = (arr, kind) => arr.map((s) => ({ p: s.p, t: s.t, kind }))
  let list
  // Two in the direction of control, then the nearest one on the other side.
  if (control.side === 'bears') list = [...pick(below.slice(0, 2), 'support'), ...pick(above.slice(0, 1), 'resistance'), ...pick(below.slice(2), 'support'), ...pick(above.slice(1), 'resistance')]
  else if (control.side === 'bulls') list = [...pick(above.slice(0, 2), 'resistance'), ...pick(below.slice(0, 1), 'support'), ...pick(above.slice(2), 'resistance'), ...pick(below.slice(1), 'support')]
  else list = [...pick(above.slice(0, 1), 'resistance'), ...pick(below.slice(0, 1), 'support'), ...pick(above.slice(1), 'resistance'), ...pick(below.slice(1), 'support')]
  const out = []
  for (const w of list) {
    if (out.some((o) => Math.abs(o.p - w.p) < same)) continue
    out.push({ ...w, label: `${fmt(w.p)} ${w.kind}` })
    if (out.length >= R.wall.suggestions) break
  }
  return out
}

// ---------------------------------------------------------------------------
// Question 3: what's the evidence? (the latest touch of your wall only)
// ---------------------------------------------------------------------------

/**
 * Finds the latest touch of the wall and reads it. A touch starts when price
 * gets into the wall's zone, and ends once price has moved resetSize normal
 * candles away. Only the latest touch is read; earlier ones are ignored.
 */
export function readLatestTouch(candles, wall, R, avg, now) {
  const E = R.evidence
  const half = R.wall.zoneSize * avg
  const reset = E.resetSize * avg
  const closed = candles.filter((k) => k.ct < now)
  const inZone = (k) => k.h >= wall - half && k.l <= wall + half
  const far = (k) => Math.abs(k.c - wall) > reset

  let away = closed.length ? far(closed[0]) : true
  let start = away ? -1 : 0
  let end = -1
  let latest = null
  for (let i = 0; i < closed.length; i++) {
    const k = closed[i]
    if (away && inZone(k)) {
      away = false
      start = i
      end = -1
    } else if (!away && far(k)) {
      away = true
      end = i
      latest = { start, end }
    }
  }
  const price = candles[candles.length - 1].c
  const zone = { top: wall + half, bottom: wall - half }
  if (!away && start >= 0) latest = { start, end: -1 }
  if (!latest) return { status: 'waiting', zone, distance: Math.abs(price - wall) }

  const s = latest.start
  const stop = latest.end >= 0 ? latest.end : closed.length - 1
  // Which way the attack came from: the side price was on before the touch.
  const before = closed[Math.max(0, s - 1)]
  const dir = before.c <= wall ? 1 : -1
  const beyond = (x) => (dir === 1 ? x > wall : x < wall)

  // The approach: the candles that brought price to the wall, including the one that got
  // there, unless that candle closed straight through it. A big candle into a wall is a
  // sprint (weakness); a big candle closing through it is the break (strength).
  const last = beyond(closed[s].c) ? s - 1 : s
  const from = Math.max(0, last - E.approachCandles + 1)
  let spike = -1
  let biggest = 0
  for (let i = from; i <= last; i++) {
    const times = avg ? size(closed[i]) / avg : 0
    if (times > biggest) {
      biggest = times
      spike = i
    }
  }
  const sprint = biggest > E.spikeTimes
  const approach = { from, to: last, kind: sprint ? 'sprint' : 'grind', spike: sprint ? spike : -1, times: biggest }

  // At the wall: closes through, wicks thrown back, and attacks absorbed after a break.
  let streak = 0
  let broke = -1
  const thrown = []
  const absorbed = []
  for (let i = s; i <= stop; i++) {
    const k = closed[i]
    if (beyond(k.c)) {
      streak++
      if (streak >= E.closesThrough && broke < 0) broke = i - E.closesThrough + 1
      if (broke >= 0 && i >= broke + E.closesThrough && (dir === 1 ? k.l < wall : k.h > wall)) absorbed.push(i)
    } else {
      streak = 0
      if (broke < 0 && (dir === 1 ? k.h > wall : k.l < wall)) thrown.push(i)
    }
  }
  const lastClose = closed[stop].c
  let outcome
  if (latest.end >= 0) outcome = beyond(lastClose) ? 'broke' : 'thrown'
  else if (streak >= E.closesThrough || (broke >= 0 && beyond(lastClose))) outcome = 'holding'
  else if (broke >= 0) outcome = 'lost'
  else if (thrown.length) outcome = 'thrown'
  else outcome = 'fighting'

  return {
    status: latest.end >= 0 ? 'done' : 'testing',
    zone, dir, start: s, end: latest.end, approach, streak, broke, thrown, absorbed, outcome,
    startTime: closed[s].t, distance: Math.abs(price - wall),
  }
}

/** Short words for question 3. */
export function describeEvidence(read, R, fmt, when) {
  if (read.status === 'waiting') {
    return { verdict: 'none', answer: 'Watching your wall', reason: `Price is ${fmt(read.distance)} away. When it gets there, the evidence shows here.`, why: 'The evidence comes when price reaches the wall: how it got there, and what the candles do once it is there.' }
  }
  const up = read.dir === 1
  const A = up ? 'Bulls' : 'Bears'
  const side = up ? 'above' : 'below'
  const back = up ? 'under' : 'above'
  const a = read.approach
  const n = R.evidence.closesThrough
  const who = up ? 'The bulls are attacking your wall from below.' : 'The bears are attacking your wall from above.'
  const into = a.kind === 'sprint' ? `They sprinted in: one candle was ${a.times.toFixed(1)} times normal size.` : 'They ground in with small, steady candles.'
  const words = {
    holding: { verdict: a.kind === 'grind' ? 'strength' : 'mixed', answer: `${A} broke through`, reason: `${who} ${into} Then ${n} candles in a row closed ${side} it, so they took the wall.` },
    lost: { verdict: 'mixed', answer: `${A} broke through, then lost it`, reason: `${who} ${into} They closed ${side} it, then got pushed back ${back}.` },
    thrown: { verdict: 'weakness', answer: `${A} thrown back`, reason: `${who} ${into} A wick got through, but the candle closed back ${back} the wall.` },
    fighting: { verdict: 'battle', answer: 'Battle at the wall', reason: `${who} ${into} No ${n} closes ${side} it in a row yet.` },
    broke: { verdict: a.kind === 'grind' ? 'strength' : 'mixed', answer: `${A} broke through`, reason: `${who} ${into} They closed ${side} it and moved away.` },
  }[read.outcome]
  const lastTouch = read.status === 'done' ? `Last touch (${when(read.startTime)}): ` : ''
  return {
    ...words,
    answer: lastTouch ? `${lastTouch}${words.answer.toLowerCase()}` : words.answer,
    why: `Your wall is one exact price. A wick through it means the attackers got in but couldn't stay. ${n} closes through it in a row means they took it. Grinding in is a sign of strength, sprinting in is usually a sign of weakness, and if they disagree, the close counts.`,
  }
}

// ---------------------------------------------------------------------------
// All three
// ---------------------------------------------------------------------------

/** minute, hour: Binance kline arrays. wall: the chosen price, or null. */
export function analyse({ minute, hour, wall, R, now = Date.now(), controlLabel = '1-hour' }) {
  const decimals = decimalsOf(minute.slice(-60).flatMap((k) => [k[1], k[2], k[3], k[4]]))
  const fmt = (p) => formatPrice(p, decimals)
  const candles = minute.map(toCandle)
  if (!candles.length) throw new Error('No candles came back for this coin.')
  const closed = candles.filter((k) => k.ct < now)
  const avg = averageSize(closed, R.evidence.averageOverCandles)
  const price = candles[candles.length - 1].c
  const hours = hour.map(toCandle).filter((k) => k.ct < now)
  const control = whoIsInControl(hours, R, price, fmt, controlLabel)
  const suggestions = suggestWalls(control, price, R, fmt)
  const read = Number.isFinite(wall) ? readLatestTouch(candles, wall, R, avg, now) : null
  return { candles, closed, decimals, fmt, price, avg, hours, control, suggestions, wall, read }
}
