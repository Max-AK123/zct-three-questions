// THE PAGE
//
// Finds the coin, draws the 1-minute chart and a small 1-hour chart, lets you
// choose your wall, and watches it: when price gets there, it alerts you and
// shows the evidence for that touch. Rules: rules.js. Answers: engine.js.
import { RULES } from './rules.js'
import { analyse, describeEvidence, formatPrice } from './engine.js'
import { coins as loadCoins, candles as loadCandles, sourceName } from './data.js'

const LW = window.LightweightCharts
const $ = (id) => document.getElementById(id)
const TEAL = '#2b8b89'
const UP = '#2a9d8f'
const DOWN = '#3f4b52'
const GREY = '#a3adad'
const INK = '#1a1a1a'
const AMBER = '#c98a12'
const WALLS = 'tq-walls'
const ALERTS = 'tq-alerts'
const TFKEY = 'tq-tf'
// Only the timeframes the video uses. Who's in control is always read on a bigger chart.
const TF = {
  '1m': { name: '1-minute', control: '1h', controlName: '1-hour', tv: '1' },
  '15m': { name: '15-minute', control: '1h', controlName: '1-hour', tv: '15' },
  '1h': { name: '1-hour', control: '4h', controlName: '4-hour', tv: '60' },
  '4h': { name: '4-hour', control: '1d', controlName: 'daily', tv: '240' },
}

let list = []
let symbol = null
let last = null
let fetchedAt = 0
let failed = false
let loading = 0
let timer = null
let lastBarTime = null
let lastState = null // for alerts: the last status and outcome seen for this coin's wall

// ---------------------------------------------------------------------------
// Small things
// ---------------------------------------------------------------------------
const local = (ms) => Math.floor(ms / 1000) - new Date(ms).getTimezoneOffset() * 60
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const base = (s) => (s || '').replace(/USDT$/, '')
function store(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* private window: kept for this visit */ }
}
let walls = store(WALLS, {})
let tf = TF[new URL(location.href).searchParams.get('tf')] ? new URL(location.href).searchParams.get('tf') : TF[store(TFKEY, '1m')] ? store(TFKEY, '1m') : '1m'
let alertsOn = store(ALERTS, false)

function toast(text) {
  const t = $('toast')
  t.textContent = text
  t.hidden = false
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => (t.hidden = true), 6000)
}

// ---------------------------------------------------------------------------
// The main chart (1-minute)
// ---------------------------------------------------------------------------
const chartOptions = {
  autoSize: true,
  layout: { background: { color: '#ffffff' }, textColor: '#6b7575', fontSize: 11, fontFamily: '"PT Sans", system-ui, sans-serif' },
  grid: { vertLines: { color: '#f1f4f4' }, horzLines: { color: '#f1f4f4' } },
  rightPriceScale: { borderColor: '#e2e7e7' },
  timeScale: { borderColor: '#e2e7e7', timeVisible: true, secondsVisible: false, rightOffset: 6 },
  crosshair: { mode: LW.CrosshairMode.Normal },
}
const chart = LW.createChart($('chart'), chartOptions)
const band = chart.addSeries(LW.AreaSeries, {
  priceScaleId: 'band', lineColor: 'rgba(0,0,0,0)', topColor: 'rgba(224,185,90,.30)', bottomColor: 'rgba(224,185,90,.30)',
  priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
  autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
})
chart.priceScale('band').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false })
const zone = chart.addSeries(LW.BaselineSeries, {
  baseValue: { type: 'price', price: 0 },
  topLineColor: 'rgba(43,139,137,.35)', bottomLineColor: 'rgba(0,0,0,0)',
  topFillColor1: 'rgba(43,139,137,.16)', topFillColor2: 'rgba(43,139,137,.16)',
  bottomFillColor1: 'rgba(0,0,0,0)', bottomFillColor2: 'rgba(0,0,0,0)',
  lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
  autoscaleInfoProvider: () => null,
})
let keepInView = []
const price = chart.addSeries(LW.CandlestickSeries, {
  upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false,
  // Keep the wall in view when it's near price, without squashing the candles for a far one.
  autoscaleInfoProvider: (original) => {
    const info = original()
    if (!info || !info.priceRange) return info
    let { minValue: lo, maxValue: hi } = info.priceRange
    const room = hi - lo
    for (const p of keepInView) {
      if (p > hi && p - hi <= room) hi = p
      if (p < lo && lo - p <= room) lo = p
    }
    return { priceRange: { minValue: lo, maxValue: hi }, margins: info.margins }
  },
})
const wallLine = chart.addSeries(LW.LineSeries, { color: INK, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title: 'Your wall', autoscaleInfoProvider: () => null })
const markers = LW.createSeriesMarkers(price, [])
let suggestionLines = []
let guardLine = null

chart.subscribeCrosshairMove((param) => {
  const legend = $('legend')
  const bar = param.seriesData && param.seriesData.get(price)
  if (!bar || !last) return void (legend.textContent = '')
  const f = (p) => formatPrice(p, last.decimals)
  const time = new Date(bar.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  legend.replaceChildren(time)
  for (const [k, v] of [['O', bar.open], ['H', bar.high], ['L', bar.low], ['C', bar.close]]) {
    legend.append(` ${k} `, Object.assign(document.createElement('b'), { textContent: f(v) }))
  }
})

// Drawing your own wall: a line follows the pointer with its price, one click drops it.
// Outside draw mode, clicking the chart does nothing.
let drawing = false
let preview = null
function startDrawing() {
  if (!last) return
  drawing = true
  $('drawbar').hidden = false
  document.querySelector('.chartbox').classList.add('drawing')
  $('draw').setAttribute('aria-pressed', 'true')
  $('draw2').setAttribute('aria-pressed', 'true')
}
function stopDrawing() {
  drawing = false
  $('drawbar').hidden = true
  document.querySelector('.chartbox').classList.remove('drawing')
  $('draw').setAttribute('aria-pressed', 'false')
  $('draw2').setAttribute('aria-pressed', 'false')
  if (preview) price.removePriceLine(preview)
  preview = null
}
function priceAt(point) {
  const p = point ? price.coordinateToPrice(point.y) : null
  return Number.isFinite(p) ? +p.toFixed(last.decimals) : null
}
chart.subscribeCrosshairMove((param) => {
  if (!drawing || !last) return
  const p = priceAt(param.point)
  if (p === null) return
  if (preview) preview.applyOptions({ price: p, title: `Click to set your wall: ${last.fmt(p)}` })
  else preview = price.createPriceLine({ price: p, color: TEAL, lineWidth: 2, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: true, title: `Click to set your wall: ${last.fmt(p)}` })
})
chart.subscribeClick((param) => {
  if (!drawing || !last) return
  const p = priceAt(param.point)
  if (p === null) return
  stopDrawing()
  setWall(p)
})
$('draw').addEventListener('click', () => (drawing ? stopDrawing() : startDrawing()))
$('draw2').addEventListener('click', () => (drawing ? stopDrawing() : startDrawing()))
$('cancel').addEventListener('click', stopDrawing)
$('clearw').addEventListener('click', () => setWall(null))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drawing) stopDrawing()
})

// ---------------------------------------------------------------------------
// The small 1-hour chart for question 1
// ---------------------------------------------------------------------------
const mini = LW.createChart($('mini'), {
  ...chartOptions,
  layout: { ...chartOptions.layout, fontSize: 10 },
  rightPriceScale: { visible: false },
  timeScale: { visible: false },
  crosshair: { mode: LW.CrosshairMode.Hidden },
  handleScroll: false,
  handleScale: false,
})
const miniPrice = mini.addSeries(LW.CandlestickSeries, { upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceLineVisible: false, lastValueVisible: false })
const miniHighs = mini.addSeries(LW.LineSeries, { color: TEAL, lineWidth: 2, lineStyle: LW.LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
const miniLows = mini.addSeries(LW.LineSeries, { color: TEAL, lineWidth: 2, lineStyle: LW.LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
const miniMarks = LW.createSeriesMarkers(miniPrice, [])

function drawMini(r) {
  const c = r.control
  const view = r.hours.slice(-120)
  if (!view.length) return
  miniPrice.setData(view.map((k) => ({ time: local(k.t), open: k.o, high: k.h, low: k.l, close: k.c })))
  const first = view[0].t
  const colour = c.side === 'bulls' ? TEAL : c.side === 'bears' ? DOWN : GREY
  const pts = (arr) => arr.filter((s) => s && s.t >= first).map((s) => ({ time: local(s.t), value: s.p }))
  miniHighs.applyOptions({ color: colour })
  miniLows.applyOptions({ color: colour })
  miniHighs.setData(pts([c.h1, c.h2]))
  miniLows.setData(pts([c.l1, c.l2]))
  const used = new Set([c.h1, c.h2, c.l1, c.l2])
  miniMarks.setMarkers(
    c.swings.filter((s) => s.t >= first).slice(-8).map((s) => ({
      time: local(s.t), position: s.type === 'high' ? 'aboveBar' : 'belowBar', shape: 'circle', size: 0.3,
      color: used.has(s) ? colour : GREY, text: used.has(s) ? s.tag : '',
    }))
  )
  mini.timeScale().fitContent()
}

// ---------------------------------------------------------------------------
// Drawing the wall and the latest touch on the main chart
// ---------------------------------------------------------------------------
function draw(r, fresh) {
  const bars = r.candles.map((k) => ({ time: local(k.t), open: k.o, high: k.h, low: k.l, close: k.c }))
  const pf = { type: 'price', precision: r.decimals, minMove: 1 / 10 ** r.decimals }
  for (const s of [price, zone, wallLine]) s.applyOptions({ priceFormat: pf })
  if (fresh || lastBarTime === null) {
    price.setData(bars)
    chart.timeScale().setVisibleLogicalRange({ from: bars.length - RULES.chart.candlesInView, to: bars.length + 6 })
  } else {
    for (const b of bars) if (b.time >= lastBarTime) price.update(b)
  }
  lastBarTime = bars[bars.length - 1].time
  const end = lastBarTime

  // Suggested walls: faint dashed lines until you pick one.
  for (const l of suggestionLines) price.removePriceLine(l)
  suggestionLines = r.suggestions.filter((w) => w.p !== r.wall).map((w) =>
    price.createPriceLine({ price: w.p, color: GREY, lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: true, axisLabelColor: '#a3adad', title: w.kind === 'resistance' ? 'Suggested resistance' : 'Suggested support' })
  )
  // The line that ends control, from question 1.
  if (guardLine) price.removePriceLine(guardLine)
  guardLine = null
  const g = r.control.guard
  if (g) guardLine = price.createPriceLine({ price: g.p, color: r.control.side === 'bulls' ? TEAL : DOWN, lineWidth: 1, lineStyle: LW.LineStyle.Dotted, axisLabelVisible: true, title: `${r.control.side === 'bulls' ? 'Last higher low' : 'Last lower high'} (${TF[tf].controlName})` })

  const rd = r.read
  keepInView = rd ? [rd.zone.top, rd.zone.bottom] : r.suggestions.slice(0, 1).map((w) => w.p)
  if (!rd) {
    zone.setData([])
    wallLine.setData([])
    band.setData([])
    markers.setMarkers([])
    return
  }
  // The wall is an exact price, so there is no band to shade, just the line.
  zone.setData([])
  wallLine.setData([{ time: bars[0].time, value: r.wall }, { time: end, value: r.wall }])

  const m = []
  const shade = []
  if (rd.status !== 'waiting') {
    const C = r.closed
    const at = (i) => local(C[i].t)
    const up = rd.dir === 1
    const a = rd.approach
    for (let i = a.from; i <= a.to; i++) shade.push({ time: at(i), value: 1 })
    // One label on the chart, at the candle that decides the touch: how price got there
    // and how it ended ("Grind · Broke through"). The wall line and the shaded approach
    // already show where price reached the wall, and separate labels on neighbouring
    // 1-minute candles pile on top of each other and on top of the candles.
    const how = a.spike >= 0 ? `Sprint ${a.times.toFixed(1)}x` : a.to >= a.from ? 'Grind' : ''
    const broke = rd.broke >= 0
    const thrown = rd.thrown.slice(-3)
    const ended = broke || thrown.length > 0
    const label = (word) => [how, word].filter(Boolean).join(' · ')
    if (a.spike >= 0) m.push({ time: at(a.spike), position: up ? 'belowBar' : 'aboveBar', shape: up ? 'arrowUp' : 'arrowDown', color: AMBER, text: ended ? '' : how })
    else if (a.to >= a.from) m.push({ time: at(a.from), position: up ? 'belowBar' : 'aboveBar', shape: 'circle', size: 0.4, color: AMBER, text: ended ? '' : how })
    thrown.forEach((i, n) => m.push({ time: at(i), position: up ? 'aboveBar' : 'belowBar', shape: up ? 'arrowDown' : 'arrowUp', color: DOWN, text: !broke && n === thrown.length - 1 ? label('Thrown back') : '' }))
    if (broke) {
      const n = RULES.evidence.closesThrough
      for (let j = 0; j < n && C[rd.broke + j]; j++) m.push({ time: at(rd.broke + j), position: up ? 'aboveBar' : 'belowBar', shape: 'circle', size: 0.5, color: TEAL, text: j === n - 1 ? label('Broke through') : '' })
    }
  }
  band.setData(shade)
  m.sort((x, y) => x.time - y.time)
  markers.setMarkers(m)
}

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------
function answer(n, text, cls, reason, why) {
  const a = $(`a${n}`)
  a.textContent = text
  a.className = `ans ${cls}`
  $(`r${n}`).textContent = reason || ''
  const w = $(`w${n}`)
  if (w) {
    w.textContent = why || ''
    const btn = document.querySelector(`[aria-controls=w${n}]`)
    if (btn) btn.hidden = !why
  }
}

function fill(r) {
  const c = r.control
  answer(1, c.answer, c.side, c.reason, c.why)
  queueMicrotask(fillStrip)
  drawMini(r)

  const box = $('walls')
  const away = (p) => `${((Math.abs(p - r.price) / r.price) * 100).toFixed(2)}% ${p > r.price ? 'above' : 'below'}`
  box.replaceChildren(
    ...r.suggestions.map((w) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sug' })
      b.append(
        Object.assign(document.createElement('b'), { textContent: r.fmt(w.p) }),
        Object.assign(document.createElement('span'), { textContent: `${w.kind === 'resistance' ? `Resistance, a ${TF[tf].controlName} high` : `Support, a ${TF[tf].controlName} low`} · ${away(w.p)}` })
      )
      b.setAttribute('aria-pressed', String(w.p === r.wall))
      b.addEventListener('click', () => setWall(w.p))
      return b
    })
  )
  const has = Number.isFinite(r.wall)
  $('draw').textContent = has ? 'Move it' : 'Draw my own wall'
  $('clearw').hidden = !has || r.autoWall
  if (has) {
    const above = r.wall > r.price
    const kind = above ? 'Resistance: the bulls have to break it' : 'Support: the bears have to break it'
    const rd = r.read
    const flipped = rd && (rd.outcome === 'broke' || rd.outcome === 'holding') ? ` The ${rd.dir === 1 ? 'bulls' : 'bears'} just broke through, so it has flipped sides.` : ''
    const head = r.autoWall ? `The wall: ${r.fmt(r.wall)}` : `Your wall: ${r.fmt(r.wall)}`
    const why = r.autoWall ? ` It's the next ${TF[tf].controlName} ${r.wall > r.price ? 'high' : 'low'} in the direction of control. Pick another or draw your own.` : ''
    answer(2, head, 'q2a', `${kind}, ${away(r.wall)}.${flipped}${why}`)
  } else {
    answer(2, 'Pick a wall', 'wait', 'A wall is the price where you expect the next battle. Pick a suggested one, or draw your own.')
  }

  const b = $('alertb')
  if (!r.read) {
    answer(3, 'Set a wall first', 'wait', 'Then the evidence shows here when price gets there.', '')
    b.disabled = true
    $('q3').classList.remove('live')
    return
  }
  const e = describeEvidence(r.read, RULES, r.fmt, clock)
  answer(3, e.answer, r.read.status === 'done' ? 'none' : e.verdict, e.reason, e.why)
  $('q3').classList.toggle('live', r.read.status === 'testing')
  b.disabled = false
  b.setAttribute('aria-pressed', String(alertsOn))
  b.textContent = alertsOn ? 'Alerts on: you will hear when price gets there' : 'Alert me when price gets there'
}

for (const w of document.querySelectorAll('.whyb')) {
  w.addEventListener('click', () => {
    const p = $(w.getAttribute('aria-controls'))
    p.hidden = !p.hidden
    w.setAttribute('aria-expanded', String(!p.hidden))
    w.textContent = p.hidden ? 'Why?' : 'Hide'
  })
}

// ---------------------------------------------------------------------------
// Alerts: when price reaches your wall, and when the evidence decides
// ---------------------------------------------------------------------------
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    for (const [at, f] of [[0, 880], [0.18, 1175]]) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.15, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.25)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 0.3)
    }
  } catch { /* no sound available */ }
}
function flashTitle(text) {
  clearInterval(flashTitle.timer)
  const was = `${base(symbol)} · ZCT Three Questions`
  let on = false
  let n = 0
  flashTitle.timer = setInterval(() => {
    document.title = (on = !on) ? `● ${text}` : was
    if (++n > 12 || document.hasFocus()) {
      clearInterval(flashTitle.timer)
      document.title = was
    }
  }, 900)
}
function notify(text) {
  toast(text)
  if (!alertsOn) return
  beep()
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification('ZCT Three Questions', { body: text })
  } catch { /* notifications refused */ }
  flashTitle(text)
}
$('alertb').addEventListener('click', async () => {
  alertsOn = !alertsOn
  save(ALERTS, alertsOn)
  if (alertsOn && 'Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission() } catch { /* fine: the sound and the tab still work */ }
  }
  if (alertsOn) beep()
  if (last) fill(last)
})

function watch(r) {
  if (!r.read) return void (lastState = null)
  const now = { status: r.read.status, outcome: r.read.outcome, start: r.read.startTime }
  const was = lastState
  lastState = now
  if (!was) return // first look at this wall: no alert for what already happened
  const coin = base(symbol)
  if (now.status === 'testing' && (was.status !== 'testing' || was.start !== now.start)) notify(`${coin} reached your wall at ${r.fmt(r.wall)}`)
  else if (now.status === 'testing' && now.outcome !== was.outcome && (now.outcome === 'holding' || now.outcome === 'thrown')) {
    notify(`${coin}: ${describeEvidence(r.read, RULES, r.fmt, clock).answer.toLowerCase()} at ${r.fmt(r.wall)}`)
  }
}

// ---------------------------------------------------------------------------
// Loading a coin, setting a wall
// ---------------------------------------------------------------------------
async function load(fresh) {
  const mine = ++loading
  const sym = symbol
  try {
    const T = TF[tf]
    const [minute, hour] = await Promise.all([loadCandles(sym, tf, 1000), loadCandles(sym, T.control, 400)])
    if (mine !== loading) return
    const wall = Number.isFinite(walls[sym]) ? walls[sym] : null
    const r = analyse({ minute, hour, wall, R: RULES, controlLabel: T.controlName })
    last = r
    draw(r, fresh)
    fill(r)
    watch(r)
    showPrice(r)
    $('cmsg').hidden = true
    fetchedAt = Date.now()
    failed = false
    $('src').textContent = sourceName()
  } catch (e) {
    if (mine !== loading) return
    failed = true
    if (fresh) {
      $('cmsg').textContent = `Couldn't load ${base(sym)}: ${e.message}. Trying again shortly.`
      $('cmsg').hidden = false
    }
  }
  tick()
}

function setWall(p) {
  if (Number.isFinite(p)) walls[symbol] = p
  else delete walls[symbol]
  save(WALLS, walls)
  lastState = null
  load(false)
}

function showPrice(r) {
  $('price').textContent = formatPrice(r.price, r.decimals)
  const row = list.find((c) => c.symbol === symbol)
  const chg = $('chg')
  if (!row) return void (chg.textContent = '')
  chg.textContent = `${row.change >= 0 ? '+' : ''}${row.change.toFixed(2)}% today`
  chg.className = `chg ${row.change >= 0 ? 'up' : 'down'}`
}

function choose(sym) {
  if (!sym) return
  symbol = sym
  lastBarTime = null
  last = null
  lastState = null
  keepInView = []
  $('coin').textContent = base(sym)
  document.title = `${base(sym)} · ZCT Three Questions`
  $('cmsg').textContent = `Loading ${base(sym)}`
  $('cmsg').hidden = false
  $('price').textContent = ''
  $('chg').textContent = ''
  for (const n of [1, 2, 3]) answer(n, 'Reading the chart', 'wait', '', '')
  showTimeframe()
  const url = new URL(location.href)
  url.searchParams.set('coin', base(sym))
  url.searchParams.set('tf', tf)
  history.replaceState(null, '', url)
  for (const b of document.querySelectorAll('.chiprow button')) b.setAttribute('aria-current', String(b.dataset.s === sym))
  clearInterval(timer)
  timer = setInterval(() => load(false), RULES.chart.refreshSeconds * 1000)
  load(true)
}

// ---------------------------------------------------------------------------
// Timeframe, TradingView, full screen
// ---------------------------------------------------------------------------
function showTimeframe() {
  const T = TF[tf]
  for (const b of document.querySelectorAll('.tfs button')) b.setAttribute('aria-pressed', String(b.dataset.tf === tf))
  $('pair').textContent = `/ USDT · ${T.name}`
  $('tfnote').textContent = `Who's in control is read on the ${T.controlName}`
  if (symbol) $('tv').href = `https://www.tradingview.com/chart/?symbol=BINANCE:${encodeURIComponent(symbol)}.P&interval=${T.tv}`
  const mini = document.querySelector('#mini')
  if (mini) mini.setAttribute('aria-label', `${T.controlName} chart with its highs and lows`)
}
for (const b of document.querySelectorAll('.tfs button')) {
  b.addEventListener('click', () => {
    if (b.dataset.tf === tf) return
    tf = b.dataset.tf
    save(TFKEY, tf)
    const url = new URL(location.href)
    url.searchParams.set('tf', tf)
    history.replaceState(null, '', url)
    showTimeframe()
    choose(symbol)
  })
}
// Expand: the chart panel fills the window, with the three answers in a strip on top.
function expanded() {
  return document.querySelector('.chartp').classList.contains('expanded')
}
function setExpanded(on) {
  document.querySelector('.chartp').classList.toggle('expanded', on)
  document.body.classList.toggle('noscroll', on)
  $('fs').setAttribute('aria-pressed', String(on))
  $('fs').textContent = on ? 'Close ✕' : 'Expand ⤢'
  $('fs2').textContent = on ? '✕' : '⤢'
  $('fs2').setAttribute('aria-label', on ? 'Close the expanded chart' : 'Expand the chart')
  fillStrip()
}
function fillStrip() {
  const strip = $('strip')
  strip.replaceChildren(
    ...[1, 2, 3].map((n) => {
      const s = document.createElement('span')
      s.append(Object.assign(document.createElement('b'), { textContent: String(n) }), $(`a${n}`).textContent)
      return s
    })
  )
}
$('fs').addEventListener('click', () => setExpanded(!expanded()))
$('fs2').addEventListener('click', () => setExpanded(!expanded()))
document.addEventListener('keydown', (e) => {
  const typing = /input|textarea/i.test(document.activeElement && document.activeElement.tagName)
  if (typing) return
  if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    setExpanded(!expanded())
  } else if (e.key === 'Escape' && expanded() && !drawing) setExpanded(false)
})

// ---------------------------------------------------------------------------
// The coin finder
// ---------------------------------------------------------------------------
const input = $('q')
const box = $('list')
let matches = []
let active = 0
const clean = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/USDT$|USD$|PERP$/, '')
const compact = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(0)}M` : `$${(v / 1e3).toFixed(0)}K`)
function find(q) {
  const s = clean(q)
  if (!s) return list.slice(0, 8)
  const starts = list.filter((c) => c.base.startsWith(s) || c.base.replace(/^1000+/, '').startsWith(s))
  const inside = list.filter((c) => !starts.includes(c) && c.base.includes(s))
  return [...starts, ...inside].slice(0, 8)
}
function render() {
  box.replaceChildren()
  if (!matches.length) {
    box.append(Object.assign(document.createElement('li'), { className: 'none', textContent: list.length ? `No coin called "${input.value}" on Binance` : 'Loading the coin list' }))
  }
  matches.forEach((c, i) => {
    const li = document.createElement('li')
    li.id = `opt${i}`
    li.setAttribute('role', 'option')
    li.setAttribute('aria-selected', String(i === active))
    li.append(
      Object.assign(document.createElement('span'), { className: 'b', textContent: c.base }),
      Object.assign(document.createElement('span'), { className: 'u', textContent: '/ USDT' }),
      Object.assign(document.createElement('span'), { className: `v ${c.change >= 0 ? 'up' : 'down'}`, textContent: `${c.change >= 0 ? '+' : ''}${c.change.toFixed(1)}%` }),
      Object.assign(document.createElement('span'), { className: 'v', textContent: `${compact(c.volume)} traded` })
    )
    li.addEventListener('mousedown', (e) => {
      e.preventDefault()
      pick(c)
    })
    box.append(li)
  })
  input.setAttribute('aria-activedescendant', matches.length ? `opt${active}` : '')
}
function open() {
  matches = find(input.value)
  active = 0
  render()
  box.hidden = false
  input.setAttribute('aria-expanded', 'true')
}
function close() {
  box.hidden = true
  input.setAttribute('aria-expanded', 'false')
}
function pick(c) {
  input.value = ''
  close()
  input.blur()
  choose(c.symbol)
}
input.addEventListener('input', open)
input.addEventListener('focus', open)
input.addEventListener('blur', close)
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (box.hidden) open()
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % Math.max(matches.length, 1)
    render()
    const el = $(`opt${active}`)
    if (el) el.scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (matches[active]) pick(matches[active])
    else if (!list.length && clean(input.value)) pick({ symbol: `${clean(input.value)}USDT` })
  } else if (e.key === 'Escape') {
    close()
    input.blur()
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== input) {
    e.preventDefault()
    input.focus()
  }
})
function chips() {
  $('chips').replaceChildren(
    ...list.slice(0, 10).map((c) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: c.base })
      b.dataset.s = c.symbol
      b.setAttribute('aria-current', String(c.symbol === symbol))
      b.addEventListener('click', () => choose(c.symbol))
      return b
    })
  )
}

// ---------------------------------------------------------------------------
// "Updated 5s ago"
// ---------------------------------------------------------------------------
function tick() {
  const dot = $('dot')
  if (!fetchedAt) {
    $('age').textContent = failed ? "Can't reach Binance right now" : 'Connecting to Binance'
    dot.className = failed ? 'dot warn' : 'dot'
    return
  }
  const s = Math.round((Date.now() - fetchedAt) / 1000)
  $('age').textContent = failed ? `Live data paused, retrying (updated ${s}s ago)` : `Live · updated ${s < 2 ? 'just now' : `${s}s ago`}`
  dot.className = failed ? 'dot warn' : 'dot on'
}
setInterval(tick, 1000)

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
async function start() {
  const wanted = clean(new URL(location.href).searchParams.get('coin') || 'BTC')
  choose(`${wanted}USDT`)
  try {
    list = await loadCoins()
    chips()
    if (!list.some((c) => c.symbol === symbol)) {
      const near = find(wanted)[0]
      if (near) choose(near.symbol)
    }
    if (last) showPrice(last)
    if (document.activeElement === input) open()
  } catch {
    $('chips').textContent = "Couldn't load the coin list. Type a coin's name and press Enter."
  }
}
start()
