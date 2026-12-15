# Style guide

How the web app looks and reads, for anyone changing it. A dev build (`pnpm dev`) shows
it all at `/styleguide`, under **Developer** in the sidebar. A real install doesn't
have that page.

The rules live in code, in `web/src/lib/styleguide/`:

- `icons.ts` lists the icon exceptions, the icon for each action, and every icon the app
  uses with what it's for.
- `rules.ts` holds the button and wording rules.
- `styleguide.test.ts` checks the whole web app against them. It runs with the other
  tests, and as a pre-commit hook whenever something under `web/src` changes.

The `/styleguide` page reads the same lists, so it can't disagree with the checks. When
a check fails, its message says what to change. If the change is deliberate, add it to
the lists in `icons.ts` or `rules.ts` instead, and say why there.

## Icons

The web app's icons all come from [Phosphor](https://phosphoricons.com), through
[unplugin-icons](https://github.com/unplugin/unplugin-icons) and `@iconify-json/ph`:

```svelte
<script lang="ts">
  import PhTrashDuotone from "~icons/ph/trash-duotone";
</script>

<button class="btn btn-sm"><PhTrashDuotone /> Delete</button>
```

Don't type a character (`✕`, `&times;`, `▶`, or a `+` before a label) or use daisyUI's
`loading` spinner in place of an icon. Characters in text, like the `×` in
"800 × 600", are fine.

Every icon the app imports must be listed in `USES` in `icons.ts`, with what it's for.
That's what the `/styleguide` page shows, and the check fails if one is missing or no
longer used.

### Weight

Phosphor draws each icon in six weights. LEDPlayr uses three of them:

- **Duotone** is the default.
- **Regular** is used where duotone would look heavy, and for structural marks.
- **Bold** is used for three icons only.

#### The rule: duotone unless the tint is a box

A duotone icon is the regular line drawing over a pale tint. On most icons the tint
fills a shape the lines draw, like the inside of `arrow-fat-up` or `check-circle`, and
it looks good. On some, the tint is a box behind the drawing, unrelated to its lines.
`plus` and `upload-simple` are like this, and look chunky. Those icons are drawn
regular.

To measure this, draw the tint and the lines separately at 128px. Find the tint's edge,
meaning the tint pixels next to a pixel outside it. Then count how much of that edge
has a line pixel within 3px of it:

- **90% or more**: a line runs along the tint, so it fills a shape. Use **duotone**.
  This holds even when the outline has a gap, as in `arrow-square-out`, where the arrow
  leaves the square through an open corner.
- **Under 90%**: the tint is a box. Use **regular**.

| Icon | Edge traced | Weight |
|---|---|---|
| `arrow-fat-up`, `check-circle`, `plus-circle`, `trash`, … | 100% | duotone |
| `users-three` | 97% | duotone |
| `clock-countdown` | 96% | duotone |
| `arrow-square-in` | 92% | duotone |
| `arrow-square-out`, `repeat` | 91% | duotone |
| `selection` | 86% | regular |
| `arrows-out-cardinal` | 85% | regular |
| `arrows-out`, `arrows-left-right`, `link-break` | 77% | regular |
| `list` | 76% | regular |
| `arrows-clockwise` | 73% | regular |
| `corners-out` | 67% | regular |
| `upload-simple` | 55% | regular |
| `download-simple` | 52% | regular |
| `spinner` | 41% | regular |
| `plus` | 17% | regular |
| `x` | 6% | regular |
| `arrows-in` | 5% | regular |
| `question-mark`, `dots-six-vertical` | 0% | regular |

The 90% line was chosen by eye. It's where the icons that looked contained, such as
`arrow-square-out` and `users-three`, separated from the ones that looked boxy.
Another measure, closing the gaps in the outline and then seeing what's enclosed, didn't
separate them: `arrow-square-out` only closes at the same gap size as `link` and
`repeat`.

To measure an icon that isn't in the table, paste this into the browser's console. It
fetches the icon from the Iconify API and logs how much of the tint's edge is traced:

```js
async function traced(name, r = 3, size = 128) {
  const svg = await (await fetch(`https://api.iconify.design/ph/${name}-duotone.svg`)).text();
  const doc = new DOMParser().parseFromString(svg.replaceAll("currentColor", "#000"), "image/svg+xml");
  const SHAPES = "path,circle,rect,line,polyline,polygon,ellipse";
  const tint = doc.documentElement.cloneNode(true);
  tint.querySelectorAll(SHAPES).forEach((e) => e.closest("[opacity]") || e.remove());
  tint.querySelectorAll("[opacity]").forEach((e) => e.removeAttribute("opacity"));
  const lines = doc.documentElement.cloneNode(true);
  lines.querySelectorAll("[opacity]").forEach((e) => e.remove());
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const mask = async (el) => {
    const blob = new Blob([new XMLSerializer().serializeToString(el)], { type: "image/svg+xml" });
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    g.clearRect(0, 0, size, size);
    g.drawImage(img, 0, 0, size, size);
    const d = g.getImageData(0, 0, size, size).data;
    return Array.from({ length: size * size }, (_, i) => d[i * 4 + 3] > 100);
  };
  const T = await mask(tint), L = await mask(lines);
  const at = (m, x, y) => x >= 0 && y >= 0 && x < size && y < size && m[y * size + x];
  let edge = 0, near = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!at(T, x, y)) continue;
      if (at(T, x + 1, y) && at(T, x - 1, y) && at(T, x, y + 1) && at(T, x, y - 1)) continue;
      edge++;
      search: for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (at(L, x + dx, y + dy)) { near++; break search; }
    }
  return `${name}: ${Math.round((100 * near) / edge)}% of the tint's edge traced`;
}

await traced("plus"); // "plus: 17% of the tint's edge traced"
```

#### Exceptions

- **Structural marks are regular.** These are small marks that are part of the page's
  furniture rather than an action: the panel and effect picker's `caret-down`, and the
  sidebar's `arrow-square-out` beside the API Docs link. The same icon used as an action
  follows the rule, so the sequence editor's Pop out is `arrow-square-out-duotone`.
- **`link` is regular**, although its tint is traced. It appears next to `link-break`,
  which is regular, and the two show the same playlist being attached or detached.
- **Bold** is used only for `x-bold`, to remove or close, and for `arrow-left-bold` and
  `arrow-right-bold`, to pull and push on the Sync page. At a small size, a heavier
  mark reads better for these.
- **No other weights.** Fill, light and thin aren't used.

### One icon per action

The same action always has the same icon.

| Action | Icon |
|---|---|
| Add, create, new | `plus-circle-duotone` |
| Edit, rename | `pencil-simple-duotone` |
| Delete | `trash-duotone` |
| Remove from a list, close | `x-bold` |
| Save | `floppy-disk-duotone` |
| Copy, duplicate | `copy-duotone` |
| Move up, move down | `arrow-fat-up-duotone`, `arrow-fat-down-duotone` |
| Undo, redo | `arrow-arc-left-duotone`, `arrow-arc-right-duotone` |
| Upload, download | `upload-simple`, `download-simple` |
| Refresh | `arrows-clockwise` |
| Snap | `magnet-duotone` |
| Play, pause, stop | `play-duotone`, `pause-duotone`, `stop-duotone` |
| Bake | `fire-duotone` |
| Loading | `spinner` with `animate-spin` |
| Drag handle | `dots-six-vertical` |
| A light | `lightbulb-filament-duotone` |
| Warning | `warning-duotone` |

"Done" has three cases:

- **`check-circle-duotone`** says all is well: the dashboard with nothing to attend to,
  Sync finding everything the same, and a success notification.
- **`check-square-duotone`** and **`square-duotone`** show whether something is chosen,
  like a model being in the group on the Layout page.
- **`check-fat-duotone`** is for everything else: finishing a trace, closing a group,
  or an upload being done.

The drawing editor's pen tool is also `pencil-simple-duotone`. It sits among the other
drawing tools, so it isn't mistaken for Edit.

## Buttons

### Colour

`btn-primary` is for the one main thing to do in a page or dialog: New, Upload, Save,
Create, Compare. `btn-secondary`, pink, is for anything that changes the real lights straight away: Play,
Stop, Start the scheduler, Start test, Try, and Bake and play, listed in `ON_THE_LIGHTS`.
Every button like that is pink, and nothing else is. The sequence editor's own Play
stays plain, as it only plays in the browser. Everything else is plain, or
`btn-ghost` in a dense row. Neutral and accent buttons aren't used, and red is only for
deleting.

### Size

`btn-sm` is the normal size. `btn-xs` is for dense rows and toolbars, such as a list's
row actions or the drawing editor's tools.

A button beside a full-size input is full size too, so they line up. Either join them
with `join-item`, or add the button to `BESIDE_AN_INPUT` in `rules.ts`. The phone
layout's menu button is also full size, to suit a thumb.

### Only an icon

A button showing only an icon is square (`btn-square`), and has an `aria-label` saying
what it does, such as "Refresh" or "Move Front porch up". Add a `title` too if what it
does isn't obvious, so it gets a tooltip.

### Deleting

Anything that deletes uses the `Delete` component, `web/src/lib/components/Delete.svelte`.
It's a red outline with the trash icon, and asks "Are you sure?" on the first press,
turning solid red while it asks. It's the only red button, and the only place the trash
icon appears. The exception is the sequence editor's Delete tool, which stays a plain
toolbar tool beside Duplicate.

- `text` changes what it says, which always starts "Delete": "Delete layer".
- `showText={false}` shows only the icon. Give it an `aria-label`, like "Delete
  Front porch".
- `dense` makes it ghost until it asks, for a crowded row. `size="xs"` makes it small.
- `confirm={false}` deletes at once. Use it when undo brings it back, as in the
  sequence editor, or when the page asks some other way.
- `yes` is the answer to a question already asked, like "Delete anyway": solid red,
  and it deletes at once.

### Delete or remove

**Delete** is for a thing in its own right that goes: a file, a layer, a group, a 3D
model, a submodel, a clip. **Remove** is for taking a part out of what you're editing:
a point from a shape, a colour from a palette, lights from a drawing, a sequence from a
playlist. Remove uses `x-bold`, isn't red, and doesn't ask.

## Asking first

`Delete` asks for itself. Everything else asks with `ask()` from `web/src/lib/ask.svelte.ts`,
which shows LEDPlayr's own dialog and resolves `true` for yes:

```ts
const yes = await ask({
  message: `Give ${name} a new key?`,
  detail: "The old one stops working at once.",
  yes: "New key",
});
```

`deletes: true` makes its yes a red Delete. The browser's `confirm()` isn't used.

A page with unsaved changes calls `guardLeaving()` while it's set up, and LEDPlayr asks
before going to another page. Closing the tab or reloading still shows the browser's
own question, as browsers don't let a page show its own then.

When deleting would break something that uses it, say what, in a soft warning alert,
with "Keep it" and a `Delete` with `yes` and "Delete anyway", as the Audio and Pictures
pages do.

## Errors

Pages call the API through `web/src/lib/api.ts`, so every problem is said the same way:
"Couldn't save Santa: the disk is full", in red, for 8 seconds. What follows "Couldn't"
says what was being done, in sentence case, naming the thing where there is one.

- `got(result, what)`: the data a call read, or `undefined` once it's said what went
  wrong.
- `done(result, what)`: whether a change worked, once it's said what went wrong.
- `failed(what, error)`: for a problem that wasn't a call, such as a thrown error.
- `message(error)`: the words alone, for a page that shows them itself, such as an
  alert or an upload's status.

```ts
const data = got(await getProject({ path: { name } }), `open ${name}`);
if (done(await delPlaylist({ path: { playlist } }), `delete ${playlist}`)) await refresh();
```

The layout, 3D models, camera views, sequences, playlists and audio are loaded with
`loadLayout()`, `loadMeshes()` and so on from `api.ts`, never straight from the client,
so each says the same thing when it can't be.

The check finds `{ error } = await` and `error.error` outside `api.ts`.

## Colours

- **error**: failed, or deletes for good.
- **warning**: needs attention.
- **success**: done, or all is well.
- **info**: worth knowing.
- **primary**: the main action, and what's chosen.

Greys are `text-base-content/70`, so they follow the light and dark themes. Tailwind's
`text-gray-*` doesn't.

### Theme colours only

Colours come from the daisyUI theme: `primary`, `secondary`, `base-100` to `base-300`,
`base-content`, `neutral`, and the four above, with an opacity such as `/70` where it
needs to be quieter. Tailwind's own palette (`bg-red-500`, `text-white`) and made-up
colours (`text-[#00ff99]`) don't follow the light and dark themes, so they aren't used.

The exception is the stage: the dark backdrop behind the lights, in the 3D views, the
display and the drawing editor. It stays dark in every theme. Its few Tailwind classes,
such as `bg-neutral-900`, are listed in `STAGE_CLASSES` in `rules.ts`, each with why.

What's drawn on the stage, in three.js, SVG or a legend, uses the colours named once in
`STAGE` in `lib/stage.ts`. A legend sets them with `style:color={STAGE.selected}`, so it
always matches the lights it explains. Any other colour in code is a value, not a style,
such as what a colour setting starts at. Those are listed in `COLOUR_VALUES`.

### No custom styles

Styling is Tailwind and daisyUI classes. `style=` is only for values worked out as the
page runs, such as a position while dragging. A style that never changes is a class, using
an arbitrary property such as `[image-rendering:pixelated]` when Tailwind has no utility.
There are no `<style>` blocks.

Badges are `badge-sm`, or `badge-xs` in a dense row. A badge showing a name that might
be long gets a `max-w-*` and puts the name in a `truncate`, with the whole name in its
`title`.

Alerts are soft (`alert-soft`). Notifications are the exception: they float over the
page, so they're solid to stand out from it.

## Spacing

Four gaps, across and down alike, and no others:

- `gap-1` within one thing: an icon and its text, a row of badges, a menu's items.
- `gap-2` for controls side by side: buttons, or an input and its button.
- `gap-3` for fields stacked in a form, panel or dialog.
- `gap-4` between sections, such as the panels on a page.

Every menu has `gap-1` between its items. daisyUI's lists nested in a menu aren't flex,
so the sidebar's are `flex flex-col gap-1`.

## Layout

From `lg` up, the sidebar is open and takes 20rem, so the window's width isn't the room
a page has. At 1286px wide, a page has under 1000px. So page layouts use container
breakpoints, which follow the page area (`@container` in `+layout.svelte`):

| Instead of | Use      | When the page has |
| ---------- | -------- | ----------------- |
| `md:`      | `@3xl:`  | 48rem (768px)     |
| `lg:`      | `@5xl:`  | 64rem (1024px)    |
| `xl:`      | `@7xl:`  | 80rem (1280px)    |

`sm:` is still fine. It's for phones, where the sidebar is closed. The window's own
breakpoints are only for things tied to the window, listed in `WINDOW_BREAKPOINTS` in
`rules.ts`: the sidebar, the phone layout's bar, and the editor filling the window's
height.

In a row, a long name truncates rather than pushing the rest onto a second line: give
it `min-w-0 flex-1 truncate`, a `title` with the whole name, and `shrink-0` on what
follows.

## Wording

- The app is always written LEDPlayr.
- Spelling is British: colour, centre, grey, cancelled, behaviour, favourite,
  initialise. `BRITISH` in `rules.ts` lists the American spellings the check looks for.
- An ellipsis is one character: "Loading…", not "Loading...".
- **Title Case** for the names of places: page titles, panel titles and the sidebar.
  Small words like "of", "and" and "the" stay lower case unless they come first: "Out
  of Date", "Compare with Another LEDPlayr".
- **Sentence case** for buttons and everything else: "Start the scheduler", "Add
  layer". Names keep their capitals (`PROPER_NOUNS` in `rules.ts`), and so do words in
  capitals, like API.

### Nothing there yet

A list with nothing in it shows the `Empty` component: what's missing, then how to make
one if there's a button for it.

```svelte
<Empty>No playlists yet. Press New playlist to make one.</Empty>
```

## Building blocks

- `Panel`: every section of a page, with a Title Case title.
- `FormDialog`: making or editing one thing in a list, with Save and Delete.
- `Delete`: deleting anything.
- `Empty`: a list with nothing in it yet.
- `ask()` and `guardLeaving()`: asking first.
- `got()`, `done()` and the loaders in `api.ts`: calling the API.
