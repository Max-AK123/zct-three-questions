# CLAUDE.md

Guidance for Claude Code working in this folder.

## What this is

ZCT Three Questions: a page that answers the three price action questions from Koroush's "How To Read Any Candlestick Chart (with Zero Indicators)" video, live, on any crypto coin.

1. Who's in control? Read from the last highs and lows on the 1-hour chart.
2. Where will it be tested? The wall: a recent 1-hour high or low, or one the person draws.
3. What's the evidence? When price reaches the wall: how it got there (grind or sprint) and where the candles close.

It never gives buy or sell signals. It answers the questions, and the person decides. Keep it that way: if someone asks "should I take this trade?", tell them what to look at and let them decide.

The person using it is most likely a trading student, not a programmer. Explain in plain language, run the commands for them, and make changes yourself when they ask.

## Setting it up (the first time)

When someone has just downloaded this folder and asks you to set it up:

1. Check Node.js 20 or newer is installed (`node --version`). If not, help them install it from nodejs.org, the LTS version. Nothing else needs installing: there are no packages to download.
2. Run the checks: `npm test`. All of them should pass.
3. Start the page: `node dev-server.js`, and leave it running.
4. Open http://localhost:4600/three-questions in their browser.
5. Tell them, in two or three sentences, what they're looking at: pick a coin, read question 1, pick or draw a wall, and the evidence appears when price gets there. Alerts work while the page is open.

If port 4600 is taken: `PORT=4610 node dev-server.js`, then use that number in the address.

## What people ask for

| They say | Do this |
|---|---|
| "set it up", "get it running" | the steps above |
| "change the rules", "make the swings bigger", "count a sprint at 3x" | change the number in rules.js (every setting has a plain-English note above it), run `npm test`, reload the page, and tell them what changed |
| "change how question X is worked out" | engine.js, the section for that question. Add a test in test/engine.test.js for the new behaviour, then `npm test` |
| "is this a good trade?" | don't answer. Point them to the three questions and what to look at on the chart |
| "put it online" | it's built for Vercel: see "Putting it online" in README.md |

## How it fits together

- index.html, styles.css: the page and its look. full.html: the "get your own copy" page.
- app.js: the coin finder, the charts, the wall, the alerts and the marks on the chart.
- engine.js: the three answers, worked out from candles. No page code, so it can be tested on its own.
- rules.js: every number the engine uses.
- data.js: live candles from Binance futures, straight from the browser, with api/binance.js as a fallback relay.
- dev-server.js: runs it on this computer.
- test/engine.test.js: the checks.

The page expects to live in a /three-questions folder (the base tag in index.html). The local server and vercel.json both handle that, so always open it at /three-questions.
