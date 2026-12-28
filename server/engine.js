// THE ENGINE
//
// Answers the three questions from candles. Pure calculations: no network, no
// page. Every number comes from rules.js. It runs on the server only: read.js
// turns what this returns into what the page draws; the tests
// (test/engine.test.js) check it.
//
// A candle here is { t, o, h, l, c, ct }: open and close time in milliseconds,
// and the four prices as numbers.
//
// The three answers follow the ZCT rules:
//   1. Who's in control: which side of the 120 SMMA the one-minute closes have
//      held for 2 hours (the same rule as the ZCT Momentum Screener).
//   2. Where it will be tested: the previous finished 1-hour and 4-hour
//      candles' highs and lows.
//   3. The evidence: the ZCT approach reading on the candles that brought
//      price to the level (a grind, a spike, or unclear).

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
// Question 1: who's in control? (1-minute closes against the 120 SMMA)
// ---------------------------------------------------------------------------

/**
 * Smoothed moving average (SMMA, also called RMA), worked out the way
 * TradingView does: the first value is the plain average of the first `len`
 * closes, then each candle is (previous * (len - 1) + close) / len.
 */
export function smma(closes, len) {
  const out = new Array(closes.length).fill(null)
  let seed = 0
  for (let i = 0; i < closes.length; i++) {
    if (i < len) {
      seed += closes[i]
      if (i === len - 1) out[i] = seed / len
    } else {
      out[i] = (out[i - 1] * (len - 1) + closes[i]) / len
    }
  }
  return out
}

/**
 * Minutes, ending now, that closes have held above (`dir` 1) or below (`dir` -1)
 * the line, forgiving up to `grace` closes in a row on the wrong side.
 */
export function heldMinutes(closes, line, dir, grace) {
  const last = closes.length - 1
  let miss = 0
  let start = null
  for (let i = last; i >= 0 && line[i] != null; i--) {
    if ((closes[i] - line[i]) * dir > 0) {
      start = i
      miss = 0
    } else if (++miss > grace) break
  }
  return start == null ? 0 : last - start + 1
}

/** 155 -> "2 hours 35 minutes". */
export function duration(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const hs = h ? `${h} hour${h === 1 ? '' : 's'}` : ''
  const ms = m ? `${m} minute${m === 1 ? '' : 's'}` : ''
  return hs && ms ? `${hs} ${ms}` : hs || ms || '0 minutes'
}

/**
 * minute: 1-minute candles, the one still forming included (as on the screener).
 * Bulls: closes have held above the slow SMMA for the hold time and the fast
 * SMMA is above the slow one. Bears: the mirror image. Anything else: nobody.
 */
export function whoIsInControl(minute, R, fmt) {
  const C = R.control
  const closes = minute.map((k) => k.c)
  const last = closes.length - 1
  const slow = smma(closes, C.slowLength)
  const fast = smma(closes, C.fastLength)
  const need = duration(C.holdMinutes)
  const S = `${C.slowLength} SMMA`
  const F = `${C.fastLength} SMMA`
  // The two lines, for the picture.
  const lines = []
  for (let i = 0; i <= last; i++) if (slow[i] != null) lines.push({ t: minute[i].t, slow: slow[i], fast: fast[i] })
  const base = { slow: slow[last], fast: fast[last], lines, above: 0, below: 0 }
  if (closes.length < C.minCandles || slow[last] == null) {
    return { ...base, unread: true, side: 'nobody', answer: 'Nobody in control', reason: 'This coin has too little history to read yet.', why: `Who's in control is read from the ${S} on the 1-minute chart, and that needs about ${duration(C.minCandles)} of candles.` }
  }
  const above = heldMinutes(closes, slow, 1, C.graceCloses)
  const below = heldMinutes(closes, slow, -1, C.graceCloses)
  // The history loaded only goes back so far: past that, it is "at least".
  const most = closes.length - C.slowLength
  const held = (n) => (n >= most ? `more than ${duration(Math.floor(most / 60) * 60)}` : duration(n))
  // The words on the page say what is read, not the whole rule: the rule stays on the server.
  const rule = `Who's in control is read on the 1-minute chart: which side of the ${S} price has held, and for how long.`
  const out = { ...base, above, below }

  if (above >= C.holdMinutes && fast[last] > slow[last]) {
    return { ...out, side: 'bulls', answer: 'Bulls in control', reason: `Price has held above the ${S} for ${held(above)}.`, why: `${rule} The ${S} is at ${fmt(slow[last])} now. If price closes back under it and stays there, the bulls lose control.` }
  }
  if (below >= C.holdMinutes && fast[last] < slow[last]) {
    return { ...out, side: 'bears', answer: 'Bears in control', reason: `Price has held below the ${S} for ${held(below)}.`, why: `${rule} The ${S} is at ${fmt(slow[last])} now. If price closes back above it and stays there, the bears lose control.` }
  }
  let reason
  if (above >= C.holdMinutes) reason = `Price has held above the ${S} for ${held(above)}, but the ${F} is still under it.`
  else if (below >= C.holdMinutes) reason = `Price has held below the ${S} for ${held(below)}, but the ${F} is still above it.`
  else if (above > below && above > 0) reason = `Price has been above the ${S} for ${duration(above)}. It takes ${need}.`
  else if (below > 0) reason = `Price has been below the ${S} for ${duration(below)}. It takes ${need}.`
  else reason = `Price is sitting on the ${S}.`
  return { ...out, side: 'nobody', answer: 'Nobody in control', reason, why: rule }
}

// ---------------------------------------------------------------------------
// Question 2: where will it be tested? (you choose; these are suggestions)
// ---------------------------------------------------------------------------

/** The newest candle that has finished. The exchange sends the forming one last. */
function previousFinished(candles, now) {
  for (let i = candles.length - 1; i >= 0; i--) if (candles[i].ct < now) return candles[i]
  return null
}

/**
 * The four key levels: the high and the low of the previous finished 1-hour
 * candle and of the previous finished 4-hour candle (the exchange's own candles).
 */
export function keyLevels(hour1, hour4, now) {
  const out = []
  for (const [frame, name, candles] of [['4H', '4-hour', hour4], ['1H', '1-hour', hour1]]) {
    const k = previousFinished(candles, now)
    if (!k) continue
    out.push({ p: k.h, t: k.t, ct: k.ct, frame, edge: 'high', name: `previous ${name} high` })
    out.push({ p: k.l, t: k.t, ct: k.ct, frame, edge: 'low', name: `previous ${name} low` })
  }
  return out
}

/**
 * All the key levels, the ones in the direction of control first: the lows for
 * the bears, the highs for the bulls. Within each, the ones price has not got
 * through yet come first, nearest first. A level price is already through is
 * still shown, marked as broken: a broken low sits above price and is now
 * resistance, a broken high sits below price and is now support.
 */
export function suggestWalls(levels, control, price, R, fmt) {
  const merge = (list) => {
    const out = []
    for (const w of list) {
      const same = out.find((o) => o.p === w.p)
      if (same) same.name = `previous 4-hour and 1-hour ${w.edge}`
      else out.push({ ...w })
    }
    return out
  }
  const nearest = (a, b) => Math.abs(a.p - price) - Math.abs(b.p - price)
  const side = (edge) => {
    const all = merge(levels.filter((l) => l.edge === edge))
    const broken = (l) => (edge === 'high' ? l.p < price : l.p > price)
    const [ahead, behind] = edge === 'high' ? ['resistance', 'support'] : ['support', 'resistance']
    return [
      ...all.filter((l) => !broken(l)).sort(nearest).map((l) => ({ ...l, kind: ahead, broken: false })),
      ...all.filter(broken).sort(nearest).map((l) => ({ ...l, kind: behind, broken: true, name: `${l.name}, already broken` })),
    ]
  }
  const highs = side('high')
  const lows = side('low')
  let list
  if (control.side === 'bears') list = [...lows, ...highs]
  else if (control.side === 'bulls') list = [...highs, ...lows]
  else {
    // Nobody in control: the nearest one each way first.
    list = []
    for (let i = 0; i < Math.max(highs.length, lows.length); i++) list.push(...highs.slice(i, i + 1), ...lows.slice(i, i + 1))
  }
  return list.slice(0, R.wall.suggestions).map((w) => ({ ...w, label: `${fmt(w.p)} ${w.kind}` }))
}

// ---------------------------------------------------------------------------
// Question 3: what's the evidence? (the ZCT approach reading, on the latest touch)
// ---------------------------------------------------------------------------

/**
 * The ZCT approach reading on candle `i`: the biggest of the last few candles
 * (high minus low) against the average candle of the hour before them.
 * Null when there is too little history before it.
 */
export function approachAt(closed, i, R) {
  const E = R.evidence
  const first = i - E.recentCandles + 1
  const from = first - E.averageCandles
  if (i >= closed.length || from < 0) return null
  let biggest = 0
  let at = first
  for (let j = first; j <= i; j++) {
    if (size(closed[j]) > biggest) {
      biggest = size(closed[j])
      at = j
    }
  }
  let sum = 0
  for (let j = from; j < first; j++) sum += size(closed[j])
  const normal = sum / E.averageCandles
  if (!(normal > 0)) return null
  const ratio = biggest / normal
  const kind = ratio < E.grindBelow ? 'grind' : ratio >= E.spikeFrom ? 'spike' : 'unclear'
  return { ratio, kind, from: first, to: i, biggest: at }
}

/**
 * Finds the latest touch of the wall and reads it. A touch starts when price
 * gets to the wall, and ends once price has moved resetSize normal candles
 * away. Only the latest touch is read; earlier ones are ignored.
 * `candles` are 1-minute candles. `since`: only touches from this time on count.
 * A key level is set by a candle's high or low, so the trades that made it are
 * not a test of it: for a key level, `since` is when that candle finished.
 */
export function readLatestTouch(candles, wall, R, avg, now, since = null) {
  const E = R.evidence
  const half = R.wall.zoneSize * avg
  const reset = E.resetSize * avg
  const closed = candles.filter((k) => k.ct < now)
  const inZone = (k) => k.h >= wall - half && k.l <= wall + half
  const far = (k) => Math.abs(k.c - wall) > reset

  let begin = 0
  if (since != null) {
    begin = closed.findIndex((k) => k.t >= since)
    if (begin < 0) begin = closed.length
  }
  // With a start time, a touch begins only when a candle trades at the wall.
  let away = since != null || !closed.length ? true : far(closed[0])
  let start = away ? -1 : 0
  let end = -1
  let latest = null
  for (let i = begin; i < closed.length; i++) {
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
  // The approach as it stands on the last finished candle, for while price is on its way.
  const current = approachAt(closed, closed.length - 1, R)
  if (!away && start >= 0) latest = { start, end: -1 }
  if (!latest) return { status: 'waiting', zone, distance: Math.abs(price - wall), current }

  const s = latest.start
  const stop = latest.end >= 0 ? latest.end : closed.length - 1
  // Which way the attack came from: the side price was on before the touch.
  const before = closed[Math.max(0, s - 1)]
  const dir = before.c <= wall ? 1 : -1
  const beyond = (x) => (dir === 1 ? x > wall : x < wall)

  // The approach is read on the last finished candle before the one that reached the wall.
  const approach = approachAt(closed, s - 1, R) || { ratio: null, kind: 'unknown', from: s, to: s - 1, biggest: -1 }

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
  // A finished touch that had its closes through and then came back is "broke through, then lost it", not a wick thrown back.
  if (latest.end >= 0) outcome = beyond(lastClose) ? 'broke' : broke >= 0 ? 'lost' : 'thrown'
  else if (streak >= E.closesThrough || (broke >= 0 && beyond(lastClose))) outcome = 'holding'
  else if (broke >= 0) outcome = 'lost'
  else if (thrown.length) outcome = 'thrown'
  else outcome = 'fighting'

  return {
    status: latest.end >= 0 ? 'done' : 'testing',
    zone, dir, start: s, end: latest.end, approach, current, streak, broke, thrown, absorbed, outcome,
    startTime: closed[s].t, distance: Math.abs(price - wall),
  }
}

const KIND = { grind: 'a grind', spike: 'a spike', unclear: 'unclear', unknown: 'not readable yet' }
const times = (a) => (a && a.ratio != null ? `${a.ratio.toFixed(1)}x normal` : '')

/** "Grind, 1.2x normal". */
export function approachWords(a) {
  if (!a || a.ratio == null) return 'Not readable yet'
  return `${a.kind[0].toUpperCase()}${a.kind.slice(1)}, ${times(a)}`
}

/**
 * Short words for question 3. A grind into a level favours the side attacking
 * it, a spike favours the side defending it, and in between there is no clear
 * edge. `verdict` is the favoured side ('bulls' or 'bears'), 'mixed' or 'none'.
 * `event` says what has happened at the wall so far, for the alerts.
 */
export function describeEvidence(read, R, fmt, when) {
  const E = R.evidence
  // The words on the page say what is read, not the formula: that stays on the server.
  const how = 'The approach is how price came into the wall: its biggest recent 1-minute candles against a normal candle for this coin. A grind into a level favours the side attacking it. A spike favours the side defending it. In between, there is no clear edge.'
  if (read.status === 'waiting') {
    const now = read.current ? ` The approach right now: ${approachWords(read.current).toLowerCase()}.` : ''
    return { verdict: 'none', favours: null, event: '', answer: 'Watching your wall', reason: `Price is ${fmt(read.distance)} away.${now} The reading that counts is the one when price gets there.`, why: how }
  }
  const up = read.dir === 1
  const attackers = up ? 'bulls' : 'bears'
  const defenders = up ? 'bears' : 'bulls'
  const A = up ? 'Bulls' : 'Bears'
  const side = up ? 'above' : 'below'
  const back = up ? 'under' : 'above'
  const a = read.approach
  const n = E.closesThrough
  const came = `The ${attackers} came into your wall from ${up ? 'below' : 'above'}`
  let favours = null
  let answer
  let reason
  if (a.kind === 'grind') {
    favours = attackers
    answer = `Evidence favours the ${attackers}`
    reason = `${came} on a grind (${times(a)}). A grind into a level favours the side attacking it.`
  } else if (a.kind === 'spike') {
    favours = defenders
    answer = `Evidence favours the ${defenders}`
    reason = `${came} on a spike (${times(a)}). A spike into a level favours the side defending it.`
  } else if (a.kind === 'unclear') {
    answer = 'No clear edge'
    reason = `${came}, and the approach was unclear (${times(a)}): bigger than a grind, smaller than a spike.`
  } else {
    answer = 'Approach not readable'
    reason = `${came}, but there were too few candles before it to read the approach.`
  }
  const since = {
    holding: [`${A} broke through`, `Since then ${n} candles in a row have closed ${side} it.`],
    lost: [`${A} broke through, then lost it`, `Since then they closed ${side} it, then got pushed back ${back}.`],
    thrown: [`${A} thrown back`, `Since then a wick got through, but the candle closed back ${back} it.`],
    fighting: ['Battle at the wall', `No ${n} closes ${side} it in a row yet.`],
    broke: [`${A} broke through`, `They closed ${side} it and moved away.`],
  }[read.outcome]
  const lastTouch = read.status === 'done' ? `Last touch (${when(read.startTime)}): ` : ''
  return {
    verdict: favours || (a.kind === 'unclear' ? 'mixed' : 'none'),
    favours,
    event: since[0],
    answer: lastTouch ? `${lastTouch}${answer[0].toLowerCase()}${answer.slice(1)}` : answer,
    reason: `${reason} ${since[1]}`,
    why: how,
  }
}

// ---------------------------------------------------------------------------
// All three
// ---------------------------------------------------------------------------

/**
 * minute: 1-minute klines (who's in control and the evidence are always read on these).
 * hour1, hour4: 1-hour and 4-hour klines (the key levels).
 * shown: the klines of the chart on screen, when it is not the 1-minute one.
 * wall: the chosen price, or null.
 */
export function analyse({ minute, hour1, hour4, shown = null, wall, R, now = Date.now() }) {
  const decimals = decimalsOf(minute.slice(-60).flatMap((k) => [k[1], k[2], k[3], k[4]]))
  const fmt = (p) => formatPrice(p, decimals)
  const minutes = minute.map(toCandle)
  if (!minutes.length) throw new Error('No candles came back for this coin.')
  const closed = minutes.filter((k) => k.ct < now)
  const avg = averageSize(closed, R.evidence.averageOverCandles)
  const price = minutes[minutes.length - 1].c
  const control = whoIsInControl(minutes, R, fmt)
  const levels = keyLevels(hour1.map(toCandle), hour4.map(toCandle), now)
  const suggestions = suggestWalls(levels, control, price, R, fmt)
  // When the wall is one of the key levels, it is tested from when its candle finished (the later one, if two share the price).
  const made = levels.filter((l) => l.p === wall).map((l) => l.ct + 1)
  const read = Number.isFinite(wall) ? readLatestTouch(minutes, wall, R, avg, now, made.length ? Math.max(...made) : null) : null
  const candles = shown ? shown.map(toCandle) : minutes
  return { candles, minutes, closed, onMinutes: !shown, decimals, fmt, price, avg, control, levels, suggestions, wall, read }
}
