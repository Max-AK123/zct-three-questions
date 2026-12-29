# ZCT Three Questions

Use it live: https://app.koroushak.io/three-questions

Pick any coin and the page walks you through the three price action questions from the video, live:

1. Who's in control? Read on the 1-hour chart: the last two highs and lows, shown on a small 1-hour chart with HH / HL / LH / LL tags. A turn only counts as a high or low once price has moved about three normal candles away from it.
2. Where will it be tested? You choose the wall. The page suggests the nearest 1-hour highs and lows (in the direction of control first), or you click the 1-minute chart to set your own.
3. What's the evidence? When price reaches your wall, the page alerts you (sound, notification, flashing tab) and reads that touch only, candle by candle: how price got there (sprint or grind), closes through, wicks thrown back, attacks absorbed. When price clears the wall, the next touch is read fresh.

It never gives buy or sell signals. It answers the questions, and the viewer decides. Your walls and the alert setting are kept in your own browser.

It looks like the ZCT Momentum Screener: the same colours, type and cards.

## Changing the rules

Every number lives in one file: rules.js. Each setting has a plain-English note above it. Change a number and save, and the page uses it the next time it loads.

| Setting                   | What it does                                                        | Now |
|---------------------------|---------------------------------------------------------------------|-----|
| control.lookbackCandles   | How far back it reads the 1-hour chart (240 = 10 days)              | 240 |
| control.swingSize         | How far price must move away for a turn to count, in 1-hour candles | 3   |
| control.sameSize          | Two highs this close count as "the same", not higher or lower       | 0.5 |
| wall.suggestions          | How many walls to suggest                                           | 3   |
| wall.zoneSize             | 0 = the wall is one exact price (the ZCT rule)                      | 0   |
| evidence.approachCandles  | 1-minute candles that count as the approach                         | 10  |
| evidence.spikeTimes       | A candle this many times normal size is a sprint                    | 4   |
| evidence.closesThrough    | Closes through the wall in a row that count as holding it           | 2   |
| evidence.resetSize        | How far price must close from the wall to end a touch               | 2   |

To change how an answer is worked out, not just a number, see engine.js. Each question has its own section there.

After changing anything, run the checks: npm test

## Running it on your computer

    node dev-server.js

Then open http://localhost:4600. Add ?coin=SOL to the address to open a coin directly.

## Files

- index.html, styles.css: the page and its look. full.html: the "get your own copy" page (app.koroushak.io/three-questions/full).
- app.js: the coin finder, the charts, your wall, the alerts and the marks.
- engine.js: the three answers, worked out from candles. It has no page code, so it can be tested on its own.
- rules.js: every number the engine uses.
- data.js: live candles from Binance futures, straight from the viewer's browser. If their country blocks it, the request goes through api/binance.js (our relay, on Vercel), and last of all to Binance spot.
- test/engine.test.js: checks the engine against made-up charts where the right answer is obvious.
- vendor/: TradingView Lightweight Charts (Apache 2.0).

## Putting it online

It's a static page plus one small relay function, built for Vercel like the screener. Import the GitHub repo into Vercel and it deploys with no settings (vercel.json pins the relay to Frankfurt). The page expects to live in a /three-questions folder (the base tag in index.html); vercel.json makes it answer there and at the root, and app.koroushak.io/three-questions points at it from the screener's site.
