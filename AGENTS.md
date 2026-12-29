# CLAUDE.md

Guidance for Claude Code working in this folder.

## What this is

ZCT Three Questions: a page that answers the three price action questions from Koroush's "How To Read Any Candlestick Chart (with Zero Indicators)" video, live, on any crypto coin.

1. Who's in control? The ZCT Momentum Screener's rule, read on 1-minute closes.
2. Where will it be tested? The wall: one of the four key levels (the highs and lows of the previous finished 1-hour and 4-hour candles), or one the person draws.
3. What's the evidence? When price reaches the wall: the ZCT approach reading (grind or spike), and what has happened at the wall since.

README.md explains every rule in detail. Every number lives in server/rules.js.

It never gives buy or sell signals. It answers the questions, and the person decides. Keep it that way: if someone asks "should I take this trade?", tell them what to look at and let them decide.

The person using it is most likely a trading student, not a programmer. Explain in plain language, run the commands for them, and make changes yourself when they ask.

## Setting it up (the first time)

When someone has just downloaded this folder and asks you to set it up:

1. Check Node.js 20 or newer is installed (`node --version`). If not, help them install it from nodejs.org, the LTS version. Nothing else needs installing: there are no packages to download.
2. Run the checks: `npm test`. All of them should pass.
3. Start the page: `node dev-server.js`, and leave it running.
4. Open http://localhost:4600/three-questions in their browser.
5. Tell them, in two or three sentences, what they're looking at: pick a coin, read question 1, pick one of the key levels or draw a wall, and the evidence appears when price gets there. Alerts work while the page is open.

If port 4600 is taken: `PORT=4610 node dev-server.js`, then use that number in the address. If Binance futures is blocked where they are: `TQ_SOURCE=spot node dev-server.js`.

## What people ask for

| They say | Do this |
|---|---|
| "set it up", "get it running" | the steps above |
| "change the rules", "hold for 3 hours", "count a spike at 3x" | change the number in server/rules.js (every setting has a plain-English note above it), run `npm test`, restart the page, and tell them what changed |
| "change how question X is worked out" | server/engine.js, the section for that question. Add a test in test/engine.test.js for the new behaviour, then `npm test` |
| "is this a good trade?" | don't answer. Point them to the three questions and what to look at on the chart |
| "put it online" | it's built for Vercel: see "Putting it online" in README.md |

## How it fits together

- public/: everything the browser gets. index.html and styles.css (the page), app.js (draws what /api/read sends back), data.js (the coin list), full.html (the "get your own copy" page), vendor/ (the chart library).
- server/: everything that stays on the server. rules.js (every number), engine.js (the three answers), market.js (fetches candles), read.js (builds what the page is sent).
- api/read.js and api/binance.js: the two small functions the page talks to.
- dev-server.js: runs it on this computer. test/: the checks.

The page expects to live in a /three-questions folder (the base tag in public/index.html). The local server and vercel.json both handle that, so always open it at /three-questions.
