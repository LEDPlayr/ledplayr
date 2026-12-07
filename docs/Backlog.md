# Backlog

Ideas to come back to. Larger pieces of work have their own plan in this directory.

## Home page dashboard

The home page only shows the logo. Make it show what's useful at a glance:

- What's playing now, and how far through it is
- What's up next, and when
- Controls to stop, or start the scheduler
- Anything that needs attention, such as controllers that can't be reached, models that
  aren't wired, or sequences that are out of date

**Needs:** `/api/player` only returns a status such as `scheduler` or `sequence`. It would
also need the current playlist, sequence and position, and the next schedule. The player
already knows when a controller can't be reached, but only logs it.

## External link icon on the OpenAPI menu item

It leaves the app, unlike the rest of the menu, so show that with a small icon.

## Point the preview camera at the show

The Test Display and sequence editor previews open pointing at a fixed spot, so most of the
show can be out of view until a saved scene is restored. The Layout page already works out
where to put the camera to fit everything in.
