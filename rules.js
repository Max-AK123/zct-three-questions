// THE RULES
//
// Every number the tool uses lives in this file. Change a number, save, and the
// page uses it the next time it loads. (Keep the commas and curly brackets.)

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
  // QUESTION 1: WHO'S IN CONTROL?  (read on the 1-hour chart)
  //   Last two highs and last two lows both clearly higher: the bulls.
  //   Both clearly lower: the bears.  Anything else: nobody (a range).
  // ---------------------------------------------------------------------------
  control: {
    // How far back it looks, in 1-hour candles. 240 = the last 10 days.
    lookbackCandles: 240,
    // A turn only counts as a high or a low once price has moved away from it
    // by at least this many normal-sized 1-hour candles. Bigger = only the big
    // swings count. Smaller = smaller swings count too.
    swingSize: 3,
    // Two highs (or two lows) closer than this many normal 1-hour candles are
    // "the same", not higher or lower.
    sameSize: 0.5,
  },

  // ---------------------------------------------------------------------------
  // QUESTION 2: WHERE WILL IT BE TESTED?  (you choose the wall)
  // The tool suggests walls: the nearest 1-hour highs and lows where price
  // turned and moved well away. You can pick one or click the chart.
  // ---------------------------------------------------------------------------
  wall: {
    // How many walls to suggest.
    suggestions: 3,
    // The wall is one exact price, like the ZCT rules: price has reached it when a
    // candle trades at or through that price. Closes are measured against it exactly.
    zoneSize: 0,
  },

  // ---------------------------------------------------------------------------
  // QUESTION 3: WHAT'S THE EVIDENCE?  (read on the latest touch of your wall)
  // ---------------------------------------------------------------------------
  evidence: {
    // How many 1-minute candles before the touch count as "the approach".
    approachCandles: 10,
    // A candle more than this many times the normal size is a sprint (a spike).
    spikeTimes: 4,
    // "Normal size" is the average 1-minute candle over this many candles.
    averageOverCandles: 120,
    // Closes through the wall in a row that count as the attackers holding it.
    closesThrough: 2,
    // A touch ends once price closes this many normal 1-minute candles away from
    // the wall (just clear of its zone). The next time price comes back, that
    // touch is read fresh, so the evidence is always about the latest touch.
    resetSize: 2,
  },
}
