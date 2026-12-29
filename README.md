# ZCT Three Questions

Use it live: https://app.koroushak.io/three-questions

Pick any coin and the page walks you through the three price action questions from the video, live:

1. Who's in control? Read on the 1-minute chart with the ZCT Momentum Screener's rule: 1-minute closes have held above the 120 SMMA for 2 hours and the 30 SMMA is above the 120 (the bulls), the mirror image below it (the bears), anything else nobody. The page shows the answer only (Bulls, Bears or Nobody in control): no reason, no "Why?" note and no moving average lines, so a visitor is not told how it is worked out. A small 1-minute chart sits under the answer.
2. Where will it be tested? You choose the wall. The page suggests the key levels: the high and the low of the previous finished 1-hour candle and of the previous finished 4-hour candle, the ones in the direction of control first (the lows for a bearish coin, the highs for a bullish one). All four are always listed: a level price is already through is marked "already broken". Or you click the chart to set your own.
3. What's the evidence? When price reaches your wall, the page alerts you (sound, notification, flashing tab) and reads that touch only, with the ZCT approach reading: the biggest of the last 3 one-minute candles before the touch against the average candle of the 60 before them. A grind into a level favours the side attacking it, a spike favours the side defending it, and in between there is no clear edge. It also says what has happened at the wall since: closes through, wicks thrown back. A key level counts as tested only after the candle that made it has finished. When price clears the wall, the next touch is read fresh.

It never gives buy or sell signals. It answers the questions, and the viewer decides. Your walls and the alert setting are kept in your own browser.

It looks like the ZCT Momentum Screener: the same colours, type and cards.

## Changing the rules

Every number lives in one file: server/rules.js. Each setting has a plain-English note above it. Change a number, save and put the site online again, and the page uses it.

The rules and the calculations run on the server and are never sent to the browser. A visitor sees the answers and the chart, not the rule file or the code that works the answers out. For who's in control the page is sent the answer alone. The "Why?" note on the evidence says what is read in general words, without the numbers.

| Setting                    | What it does                                                           | Now |
|----------------------------|------------------------------------------------------------------------|-----|
| control.slowLength         | The slow line price has to hold one side of (the 120 SMMA)             | 120 |
| control.fastLength         | The fast line that has to be on the same side (the 30 SMMA)            | 30  |
| control.holdMinutes        | How long price must have held one side of the slow line, in minutes    | 120 |
| control.graceCloses        | Closes in a row on the wrong side that are forgiven                    | 5   |
| control.minCandles         | 1-minute candles of history a coin needs to be read at all             | 280 |
| wall.suggestions           | How many walls to suggest (four key levels at most)                    | 4   |
| wall.zoneSize              | 0 = the wall is one exact price (the ZCT rule)                         | 0   |
| evidence.recentCandles     | The last 1-minute candles checked for the biggest one                  | 3   |
| evidence.averageCandles    | Candles before those that make "normal size" for the approach          | 60  |
| evidence.grindBelow        | Under this many times normal, the approach is a grind                  | 1.5 |
| evidence.spikeFrom         | At this many times normal or more, it is a spike                       | 4   |
| evidence.closesThrough     | Closes through the wall in a row that count as holding it              | 2   |
| evidence.resetSize         | How far price must close from the wall to end a touch                  | 2   |

To change how an answer is worked out, not just a number, see server/engine.js. Each question has its own section there.

After changing anything, run the checks: npm test

## Running it on your computer

    node dev-server.js

Then open http://localhost:4600/three-questions. Add ?coin=SOL to the address to open a coin directly. To read from Binance spot only, start it with TQ_SOURCE=spot set.

## Files

What the visitor's browser gets (the public folder, the only one that is served):

- public/index.html, public/styles.css: the page and its look.
- public/full.html: the "get your own copy" page (app.koroushak.io/three-questions/full), with the prompt to paste into Claude Code.
- public/app.js: the coin finder, the charts, your wall and the alerts. It only draws: every 10 seconds it asks /api/read for the coin, the chart on screen and your wall, and shows what comes back.
  The timeframe buttons change the chart on screen only: who's in control and the evidence are always read on 1-minute candles, so the one thing marked on the chart is drawn on the 1-minute chart: the two closes through your wall are highlighted and labelled "Entry trigger confirmed". Reaching the wall, wicks thrown back and the approach are not marked on the chart; question 3 tells them.
- public/data.js: the coin list for the finder, from Binance futures straight from the viewer's browser. If their country blocks it, the request goes through api/binance.js (our relay), and last of all to Binance spot.
- public/vendor/: TradingView Lightweight Charts (Apache 2.0).

What stays on the server:

- server/rules.js: every number the engine uses.
- server/engine.js: the three answers, worked out from candles. It has no page or network code, so it can be tested on its own.
- server/market.js: fetches the candles (Binance futures, then Binance spot). Candles are shared between viewers for a few seconds, and a coin already loaded is topped up with its newest candles only, to keep the load on Binance small.
- server/read.js: runs the engine and builds what the page is sent: the answers in words, the candles to draw, the candles that confirmed a break of the wall.
- api/read.js: the address the page asks, /api/read?coin=BTC&tf=1m&wall=95000.
- api/binance.js: the relay for the coin list.

Checks:

- test/engine.test.js: checks the engine against made-up charts where the right answer is obvious.
- test/read.test.js: checks what the page is sent, that no rule number or engine file reaches the public folder, and the candle store.

## Putting it online

It's a static page (the public folder) plus two small functions (api/read.js and api/binance.js), built for Vercel like the screener. Import the GitHub repo into Vercel and it deploys with no settings: vercel.json serves the public folder only and pins the functions to Frankfurt.

The page expects to live in a /three-questions folder (the base tag in public/index.html): vercel.json makes it answer there as well as at the root, and app.koroushak.io/three-questions points at it from the screener's site.
