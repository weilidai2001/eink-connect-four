# E-ink Connect Four

Connect Four made for a black-and-white e-ink tablet (Boox Note Air 2) and playable in any
browser. Drop discs, get four in a row. Static files, no build step, no dependencies, no server
of its own.

**Play:** https://weilidai2001.github.io/eink-connect-four/

## Three ways to play

- **Two players on this device.** Pass the tablet. Players take turns going first (or Black
  always goes first, under **Menu**), and the bars keep a running score.
- **Play the computer.** Ten computer friends, from Sleepy Snail to Wise Owl. Pick who goes first
  and your disc colour. Beat a friend and the next one is suggested.
- **Two devices over the internet.** One player on the tablet, the other on a laptop, phone or
  second tablet: **New → Host an online game** shows a four-digit room code, and the other device
  uses **New → Join an online game** (or opens a link ending `?join=1234`). Each device drops only
  its own discs, can undo only its own last disc until the other player replies, and can resign.
  For a rematch both press **Play again**; colours stay and the other player goes first.

The online games meet through public MQTT relays over secure WebSockets, the same approach as the
[e-ink chess](https://github.com/weilidai2001/eink-chess) game, so lost messages, the tablet
sleeping and page reloads all recover. Leaving the room brings back the game that was on the device.

## The computer friends

| Level | Friend | Plays like |
|---|---|---|
| 1 | Sleepy Snail | Drops discs almost anywhere; misses most of its own wins |
| 2 | Little Ladybug | Finishes some rows of four, hardly ever blocks |
| 3 | Busy Bee | Takes most wins, blocks now and then |
| 4 | Happy Hedgehog | Builds rows, blocks about half the time |
| 5 | Bouncy Rabbit | Blocks more than half, walks into traps |
| 6 | Curious Cat | Almost always blocks, avoids most traps |
| 7 | Sly Fox | Never misses a block, looks one move ahead |
| 8 | Brave Bear | Looks two moves ahead |
| 9 | Tricky Raccoon | Looks three moves ahead |
| 10 | Wise Owl | Looks four moves ahead: a grown-up intermediate player, not a perfect one |

A five-year-old beginner fits levels 1 to 3, an eight-year-old levels 3 to 7, grown-ups 8 to 10.
The levels were tuned by playing thousands of games against model players (`npm run ladder`); each
level beats the one before it about two games in three, and a deep search still beats Wise Owl
most of the time. [docs/design.md](docs/design.md) has the numbers.

**Hint** shows a good column for the player to move (and says "block column 3!" when it matters);
**Undo** takes back your last disc, and the computer's reply with it.

## Made for e-ink

- Pure black and white: a hatched board with round holes, solid black discs and ringed white
  discs, so the two colours never look alike. A line runs through the winning four.
- Tap a column to drop a disc. **Menu → Dropping a disc → Tap twice** shows where the disc will
  land first, which suits small fingers.
- Discs fall in three still frames (**Step by step**, the default on touch screens) to keep
  ghosting low; **Slide** (the default with a mouse) is smooth, **Jump** is off. Only the holes
  that change are redrawn. **Menu → Clear ghosting** flashes the panel.
- The strip under the board says the last move in words ("Busy Bee dropped in column 5") and
  replays it when tapped.
- On a laptop, keys 1 to 7 drop in a column, and the arrow keys and Enter work too.
- Every game is saved on every move, and the app works offline after the first visit.

## On a Boox

Open the link in the browser, then use the browser menu's **Add to Home screen** to get a
full-screen app. In the E-Ink Center, the **HD** or **Normal** refresh mode shows the hatching best.

## Development

```bash
npm test         # rules, computer friends, and online games over a lossy relay (Node 18+)
npm run ladder   # measure every level against the next and against model players (a few minutes)
npm start        # serves on http://localhost:8646
```

To play both sides of an online game on one computer, open the second tab with `?seat=b` so the
two keep separate saved games, e.g. `http://localhost:8646/?seat=b&join=1234`.

| File | What it does |
|---|---|
| `js/engine.js` | Rules: dropping discs, four in a row, full board |
| `js/ai.js` | The ten computer friends, the hint, and the search they share |
| `js/art.js` | Friend faces and the discs in the player bars |
| `js/match.js` | One online game as plain data: whose turn, undo, resign, merging the other device's state |
| `js/session.js`, `js/net.js`, `js/mqtt.js` | Keeping two devices in step over public MQTT relays (shared with e-ink chess) |
| `js/app.js` | Board, falling discs, screens, taps, layout |
| `tools/ladder.mjs` | Plays the levels against each other and against model players |

New code avoids optional chaining and class fields, and the CSS avoids `inset`, `aspect-ratio`,
`min()`/`max()` and flex `gap`, for older e-reader WebViews. When you change a file the app caches,
bump `CACHE` in `sw.js` so installed copies update.

## License

MIT
