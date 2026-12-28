// THE RULES
//
// Every number the tool uses lives in this file. It stays on the server: the
// page is sent the answers, never this file. Change a number, save and put the
// site online again, and the page uses it. (Keep the commas and curly brackets.)

export const RULES = {
  // ---------------------------------------------------------------------------
  // THE CHART
  // ---------------------------------------------------------------------------
  chart: {
    // 1-minute candles in view when a coin opens. 240 = the last 4 hours.
    candlesInView: 240,
    // How often the page fetches fresh candles, in seconds.
    refreshSeconds: 10,
  },

  // ---------------------------------------------------------------------------
  // QUESTION 1: WHO'S IN CONTROL?  (read on the 1-minute chart)
  // The same rule as the ZCT Momentum Screener.
  //   1-minute closes have held above the 120 SMMA for 2 hours, and the 30 SMMA
  //   is above the 120 SMMA: the bulls.
  //   The mirror image below it: the bears.  Anything else: nobody.
  // ---------------------------------------------------------------------------
  control: {
    // The slow line price has to hold one side of. 120 = the 120 SMMA.
    slowLength: 120,
    // The fast line that has to be on the same side of the slow one. 30 = the 30 SMMA.
    fastLength: 30,
    // How long price must have held one side of the slow line, in minutes. 120 = 2 hours.
    holdMinutes: 120,
    // Closes on the wrong side of the line that are forgiven, in a row. One more ends the hold.
    graceCloses: 5,
    // A coin needs at least this many 1-minute candles of history to be read at all.
    minCandles: 280,
    // 1-minute candles shown in the small picture under the answer. 240 = the last 4 hours.
    pictureCandles: 240,
  },

  // ---------------------------------------------------------------------------
  // QUESTION 2: WHERE WILL IT BE TESTED?  (you choose the wall)
  // The tool suggests the key levels: the high and the low of the previous
  // finished 1-hour candle and of the previous finished 4-hour candle. The ones
  // in the direction of control come first (the lows for the bears, the highs
  // for the bulls). A level price is already through is still shown, marked as
  // already broken. You can pick one or click the chart.
  // ---------------------------------------------------------------------------
  wall: {
    // How many walls to suggest (there are four key levels at most).
    suggestions: 4,
    // The wall is one exact price, like the ZCT rules: price has reached it when a
    // candle trades at or through that price. Closes are measured against it exactly.
    zoneSize: 0,
  },

  // ---------------------------------------------------------------------------
  // QUESTION 3: WHAT'S THE EVIDENCE?  (the ZCT approach reading, on the latest
  // touch of your wall, always on 1-minute candles)
  //   The biggest of the last 3 candles against the average candle of the 60
  //   before them. A grind into a level favours the side attacking it. A spike
  //   favours the side defending it. In between, no clear edge.
  // ---------------------------------------------------------------------------
  evidence: {
    // How many of the last 1-minute candles are checked for the biggest one.
    recentCandles: 3,
    // "Normal size" for the approach is the average candle over this many candles before those.
    averageCandles: 60,
    // Under this many times normal, the approach is a grind.
    grindBelow: 1.5,
    // At this many times normal or more, the approach is a spike. In between is unclear.
    spikeFrom: 4,
    // "Normal size" for the touch below is the average 1-minute candle over this many candles.
    averageOverCandles: 120,
    // Closes through the wall in a row that count as the attackers holding it.
    closesThrough: 2,
    // A touch ends once price closes this many normal 1-minute candles away from
    // the wall. The next time price comes back, that touch is read fresh, so the
    // evidence is always about the latest touch.
    resetSize: 2,
  },
}
