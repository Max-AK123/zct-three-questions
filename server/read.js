// THE READING THE PAGE GETS
//
// Runs the engine on the server and hands the page only what it shows: the
// three answers in words, the candles and lines to draw, and the marks for the
// latest touch. The rules and the calculations stay here. The page never
// receives rules.js or engine.js.
import { RULES } from './rules.js'
import { analyse, describeEvidence, approachWords } from './engine.js'

const TIMEFRAMES = new Set(['1m', '15m', '1h', '4h'])

/** A clock time in a sentence is sent as {{milliseconds}}: the page prints it in the viewer's own time. */
const stamp = (ms) => `{{${ms}}}`

/** What the page asked for, checked: { symbol, tf, wall }. Throws on anything odd. */
export function parse(params) {
  const coin = String(params.get('coin') || '').toUpperCase().replace(/USDT$/, '')
  if (!/^[A-Z0-9]{1,20}$/.test(coin)) throw new Error('Unknown coin')
  const tf = params.get('tf') || '1m'
  if (!TIMEFRAMES.has(tf)) throw new Error('Unknown timeframe')
  const text = params.get('wall')
  let wall = null
  if (text != null && text !== '') {
    wall = Number(text)
    if (!Number.isFinite(wall) || wall <= 0) throw new Error('Unknown wall')
  }
  return { symbol: `${coin}USDT`, tf, wall }
}

/** The marks for the latest touch on the 1-minute chart: where, which shape, what it says. */
function marksFor(rd, closed, R) {
  const marks = []
  const shade = []
  if (rd.status === 'waiting') return { marks, shade }
  const at = (i) => closed[i].t
  const up = rd.dir === 1
  const withAttack = up ? 'belowBar' : 'aboveBar'
  const atWall = up ? 'aboveBar' : 'belowBar'
  const a = rd.approach
  for (let i = a.from; i <= a.to; i++) shade.push(at(i))
  if (a.to >= a.from) {
    marks.push({ t: at(a.kind === 'grind' ? a.from : a.biggest), position: withAttack, shape: a.kind === 'spike' ? (up ? 'arrowUp' : 'arrowDown') : 'circle', size: 0.4, tone: 'approach', text: `${a.kind[0].toUpperCase()}${a.kind.slice(1)} ${a.ratio.toFixed(1)}x` })
  }
  marks.push({ t: at(rd.start), position: atWall, shape: 'square', size: 0.5, tone: 'wall', text: 'Reached the wall' })
  const thrown = rd.thrown.slice(-3)
  thrown.forEach((i, n) => marks.push({ t: at(i), position: atWall, shape: up ? 'arrowDown' : 'arrowUp', tone: 'thrown', text: n === thrown.length - 1 ? 'Thrown back' : '' }))
  if (rd.broke >= 0) {
    const n = R.evidence.closesThrough
    for (let j = 0; j < n && closed[rd.broke + j]; j++) marks.push({ t: at(rd.broke + j), position: atWall, shape: 'circle', size: 0.5, tone: 'broke', text: j === n - 1 ? 'Broke through' : '' })
  }
  marks.sort((x, y) => x.t - y.t)
  return { marks, shade }
}

/**
 * Klines in, the page's reading out.
 * minute, hour1, hour4, shown: as in engine.js analyse(). wall: the chosen price or null.
 */
export function view({ symbol, tf = '1m', source = 'Binance', minute, hour1, hour4, shown = null, wall = null, now = Date.now(), R = RULES }) {
  const r = analyse({ minute, hour1, hour4, shown, wall, R, now })
  const row = (k) => [k.t, k.o, k.h, k.l, k.c]
  const tidy = (x) => +x.toFixed(r.decimals + 2)
  const picture = r.minutes.slice(-R.control.pictureCandles)
  // The two lines: the whole 1-minute chart when that is on screen, else just the small picture.
  const from = r.onMinutes ? 0 : picture[0].t
  const c = r.control
  const out = {
    symbol,
    tf,
    source,
    at: now,
    decimals: r.decimals,
    price: r.price,
    onMinutes: r.onMinutes,
    candles: r.candles.map(row),
    picture: picture.map(row),
    control: {
      side: c.side,
      answer: c.answer,
      reason: c.reason,
      why: c.why,
      slowName: `${R.control.slowLength} SMMA`,
      fastName: `${R.control.fastLength} SMMA`,
      lines: c.lines.filter((p) => p.t >= from).map((p) => [p.t, tidy(p.slow), tidy(p.fast)]),
    },
    suggestions: r.suggestions.map((w) => ({ p: w.p, kind: w.kind, name: w.name })),
    wall: Number.isFinite(wall) ? wall : null,
    read: null,
    evidence: null,
    page: { candlesInView: R.chart.candlesInView, refreshSeconds: R.chart.refreshSeconds },
  }
  if (r.read) {
    const rd = r.read
    const e = describeEvidence(rd, R, r.fmt, stamp)
    out.read = {
      status: rd.status,
      outcome: rd.outcome ?? null,
      dir: rd.dir ?? null,
      startTime: rd.startTime ?? null,
      zone: rd.zone,
      // The touch is read on 1-minute candles, so its marks belong on the 1-minute chart only.
      ...(r.onMinutes ? marksFor(rd, r.closed, R) : { marks: [], shade: [] }),
    }
    out.evidence = { verdict: e.verdict, answer: e.answer, reason: e.reason, why: e.why, event: e.event, approach: rd.approach ? approachWords(rd.approach) : '' }
  }
  return out
}
