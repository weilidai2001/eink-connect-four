# Design notes (December 2026)

Goal: Connect Four for a black-and-white e-ink tablet (Boox Note Air 2, 10.3" Carta, 1404×1872,
laid out about 702×936 CSS pixels in its browser), opened from a URL, for a family: two players
on one tablet, the tablet against a laptop over the internet, and a computer opponent that a
five-year-old can beat and a grown-up still enjoys.

## Looks

- **Disc colours that cannot be confused in black and white.** Black discs are solid with a white
  ring inside; white discs have a thick black rim and a thin inner ring; empty holes have a thin
  outline. The board behind the holes is hatched (crisp in every Boox refresh mode, where greys
  dither); **Plain** turns the hatching off.
- **A disc held above the board.** The row of column numbers above the board shows the disc that is
  about to drop over its column, for a hint, a first tap (with **Tap twice**) or the mouse.
- **Falling in three still frames.** Every e-ink repaint can leave a ghost, so a disc appears above
  the board, a third of the way down, two thirds, then in place: it reads as falling for four
  repaints. Laptops get a smooth fall with gravity.
- **No animation for the win.** A thick line (white edge, black core, so it shows over both disc
  colours) runs through the four, and the winning discs get an outer ring. The result appears after
  a short pause so the line is seen first.
- Board size follows the screen: 97 px holes on the Note Air 2 in portrait, with the player bars,
  last-move strip and four big buttons below; beside the board in landscape.

## Computer friends

All ten use one recipe with different settings (`js/ai.js`):

1. take a win, with chance `win`;
2. block the other player's win, with chance `block`;
3. otherwise score every column and play the best. Levels 1–6 score the board just after their own
   disc lands (open twos and threes, discs near the middle) and, with chance `safe`, avoid a column
   that lets the other player win on top. Levels 7–10 search 1–4 discs ahead with alpha-beta.
   `noise` is added to every score, and `slip` is the chance of taking the second-best column.

A friend that misses a win does not stumble into it through the score either, so a low level's
missed wins are real misses, the way a small child's are.

### How the levels were set

There is no rating system for children at Connect Four, so the levels were tuned against model
players with the same recipe, each standing in for one of the people the game is for, then
measured with `npm run ladder` (300 games per pairing, players taking turns to go first). Scores
are wins plus half the draws, for the model.

| Model | Stands in for | Settings |
|---|---|---|
| child5 | a five-year-old beginner | finishes half its rows of four, blocks 15%, otherwise nearly random |
| child8 | an eight-year-old beginner | takes 90% of wins, blocks half, a little care about traps |
| child8i | an eight-year-old who has played a lot | always wins, blocks 85%, avoids most traps |
| adult | a grown-up intermediate player | always wins and blocks, looks three discs ahead |
| strong | far beyond the friends | looks eight discs ahead, no noise |

| Level | child5 | child8 | child8i | adult | strong |
|---|---|---|---|---|---|
| 1 | 81% | 97% | 99% | 100% | 100% |
| 2 | 56% | 91% | 98% | 100% | 100% |
| 3 | 33% | 75% | 92% | 100% | 100% |
| 4 | 14% | 50% | 79% | 100% | 100% |
| 5 | 9% | 41% | 64% | 97% | 98% |
| 6 | 1% | 18% | 44% | 91% | 98% |
| 7 | 1% | 9% | 30% | 80% | 98% |
| 8 | 0% | 4% | 15% | 65% | 93% |
| 9 | 0% | 4% | 11% | 58% | 93% |
| 10 | 0% | 0% | 8% | 41% | 83% |

Each level against the one before: 70%, 72%, 70%, 70%, 67%, 72%, 72%, 64%, 61% (levels 2–10).

Reading it: a five-year-old beginner should win most games against Sleepy Snail, about half
against Little Ladybug, and find Busy Bee a stretch. An eight-year-old beginner is even with Happy
Hedgehog; one who has played a lot is even with Curious Cat. A grown-up intermediate player wins
about two in three against Brave Bear and a bit under half against Wise Owl, which a strong player
beats more than four times in five. That is the brief: the top level plays like a grown-up
intermediate player, not a perfect one.

The first attempt had Wise Owl searching five discs ahead; the intermediate-adult model won only
31% against it, so it came down to four with more noise. Sleepy Snail started out too good for the
five-year-old model (67%) and now plays almost at random.

Thinking is quick: over 1,255 positions from real games on a laptop, Wise Owl took 2 ms at most
and the hint (which looks five discs ahead) 6 ms, so even a tablet twenty times slower stays well
under a fifth of a second (not yet timed on the Note Air 2 itself). The pause before the
computer's disc is there on purpose, so a child sees their own disc land first.

## Two devices

The networking is the e-ink chess game's: a four-digit room code, public MQTT relays over secure
WebSockets (one on port 443), and whole-state sync with revision numbers. What is specific here:

- The list of columns is shared, but each device only adds discs of its own colour and checks the
  other device's discs against the rules (a real column, not full, game not over).
- Going first is a real advantage in Connect Four, so players **keep their colour and take turns
  going first** from game to game, rather than swapping colours as in chess. Black goes first in
  the first game.
- **Undo** is only for the player who just dropped a disc, until the other player replies; the
  host carries it out as a new game number, so both devices always agree on which disc came back.
- No draw offers: a game is at most 42 discs, and a full board is a draw anyway. **Resign** is
  there to end a game early.
