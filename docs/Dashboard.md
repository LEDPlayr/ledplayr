# Home Page — Plan

## Background

The home page shows the logo and "Use the menu on the left". It's the first page anyone
sees, and the one most likely to be opened on a phone, out in the garden, to check that the
show is on. It should answer three questions at a glance:

- **What's playing?** And how far through it is.
- **What's next?** The next sequence, and when the next show starts.
- **Is anything wrong?** Anything that would stop tonight's show looking right.

Today the server can't answer most of them. `/api/player` only says what the player is
doing (`scheduler`, `playlist`, `sequence`, `testing` or `stopped`), not what it's playing.
The player knows its playlist, sequence and frame, but keeps them to itself. It can find
the schedule that's on now, but not the next one. It notices when a controller can't be
sent to, but only logs it.

---

## The page

One column on a phone, two side by side on a wider screen.

### Now playing

What the player is doing, in words: "Playing *Jingle Bells* from the *Evening* playlist,
until 22:00", or "Stopped", or "Waiting for the next show at 17:00". Below it:

- A bar showing how far through the sequence it is, with the time gone and the time left.
  The page moves it on smoothly between updates, from when the sequence started.
- Which time round the playlist it is, if it loops a set number of times.
- **Stop**, and **Start scheduler**, the same as the sidebar's button.

### Up next

- The next sequence in the playlist.
- The next show: the next time a schedule starts, which playlist, and until when. When the
  next one is days away, the day as well: "Friday at 17:00".
- Today's shows, if there are any more, as a short list.

### Needs attention

Each with a link to where it's put right. Nothing shows when all is well, apart from a
line saying so.

- **The scheduler is stopped, but a show should be on now.** The most likely reason for
  a dark house.
- **A controller couldn't be sent to** the last time it was, and when. The player tells
  the server, rather than only logging it.
- **A sequence in a scheduled playlist is out of date,** because the layout has changed
  since it was baked. Sequences already know this.
- **Lights that aren't wired** to a controller, so they'll never light. From the layout.
- **A controller that's turned off,** which has lights wired to it.
- **A scheduled playlist with nothing in it,** or a sequence whose audio file is missing.

---

## Guiding principles

- **Nothing new to set up.** Everything comes from what LEDPlayr already knows.
- **Cheap to keep open.** A phone left on the page shouldn't slow the Pi down. It asks
  every few seconds, and the answers are small.
- **Each warning says how to fix it,** and links there.
- **The player stays in charge of timing.** It reports what it's doing; it doesn't wait for
  anyone to ask.

---

## Milestone 1 — Now playing

**Goal:** The page says what's playing, how far through, and can stop or start it.

**Status:** Done. The player says what it's playing as each sequence starts, and
`/api/player/now` gives how far through it is when it answers, so a phone whose clock is
wrong still shows the right place. On a copy of the instance, with no network, the bar
stayed within a quarter of a second of the player's own position. Stop and Start Scheduler
work from the page. Started by the scheduler, it names the schedule's playlist and when it
ends.

### Tasks
1. The player keeps what it's doing where the web server can read it: the mode, the
   playlist, the sequence, when the sequence started, its length, and which time round
   the playlist it is.
2. An endpoint for it, `/api/player/now`. `/api/player` stays as it is, for the sidebar
   and anything else that uses it.
3. The page's **Now playing** card, with Stop and Start scheduler.

### Success criteria
- Playing a sequence from the API, on a copy of the instance and with no real controllers,
  the page names it, and the bar is within a second of where the player is.
- Stopping from the page stops the player, and the page says so within a few seconds.

---

## Milestone 2 — Up next

**Goal:** The page says what's next, and when the next show is.

**Status:** Done. The next show is worked out by the same rules the scheduler plays by:
on its days, between its dates, and between its start and end on the same day, so a
schedule can't run past midnight. Times are on the player's own clock, as the
scheduler's are, so a show at 17:00 stays at 17:00 when the clocks change. Run on a copy
of the local schedules every hour for a week, and around the end of the season, it named
the same show as working it out by hand all 336 times. The page also says which sequence
plays next.

### Tasks
1. Work out when each schedule next starts, from its days, dates and times, as a pure
   function with tests: days of the week, date ranges, and the clocks changing.
2. Add the next show, and the rest of today's, to `/api/player/now`.
3. The **Up next** card.

### Success criteria
- With the local schedules, the page names the same next show as working it out by hand,
  for times through a whole week.

---

## Milestone 3 — Needs attention

**Goal:** The page lists anything that would stop the show looking right.

**Status:** Done. Every check is on the server, at `/api/player/attention`, and the page
asks every 15 seconds. The player notes each controller it can't send to, and clears it
when a send gets through. Controllers that failed the same way at the same time, such as
when the network's down, share one line. On a copy of the instance with no network, each
problem appeared on the page when it was made and went when it was put right: a
controller turned off, a model taken off its controller, a light moved under a baked
sequence, a scheduled playlist with nothing turned on, a missing audio file, a show due
with the scheduler stopped (put right from the card's own button), and every controller
failing (put right by pointing them at the machine itself). Only sequences baked from a
project can go out of date, so imported ones, like everything the local schedules play
now, never show as out of date.

### Tasks
1. The player reports controllers it can't send to, and when they're reachable again.
2. Check for each problem above, all on the server, at `/api/player/attention`. The
   layout's on the server too, so there's no need to split them.
3. The **Needs attention** card, each with a link.

### Success criteria
- Each warning appears when its problem is made on a copy of the instance, and goes when
  it's put right.

---

## Stretch goals

For later, once the three milestones are done.

- **Playing something from the home page.** Done: the Now Playing card can play any
  playlist, or any sequence once. The same control is on the Test Lights page, the
  Playlists page has **Play**, and the sequence editor has **Bake and play**, which plays
  the project on the lights and stays in the editor.

## Not in this plan

- **A live view.** The house lit as it should be now, by playing the same sequence in
  step with the player. Dropped: it can only show what's meant to be playing, not what
  the lights are doing, and the page already says what's playing and which controllers
  can't be reached.

- **Checking controllers while nothing is playing.** DDP doesn't answer, so the only way
  to know a controller is there is to send to it. Some controllers have their own web
  page that could be asked, but not all.
- **History,** such as how many hours the show has run.
- **More than one LEDPlayr.** That's `docs/Sync.md`.
