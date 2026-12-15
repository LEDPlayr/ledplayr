<script lang="ts">
  import type { Icon, Measured } from "#lib/styleguide/icons.js";

  import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
  import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import { failed } from "#lib/api.js";
  import { ask } from "#lib/ask.svelte.js";
  import Delete from "#lib/components/Delete.svelte";
  import Empty from "#lib/components/Empty.svelte";
  import Panel from "#lib/components/Panel.svelte";
  import { STAGE } from "#lib/stage.js";
  import {
    ACTIONS,
    BOLD,
    BOX_TINT,
    FAMILY,
    NEAR_THRESHOLD,
    STRUCTURAL,
    TRACED_THRESHOLD,
    USES,
  } from "#lib/styleguide/icons.js";
  import {
    BESIDE_AN_INPUT,
    BRITISH,
    COLOUR_VALUES,
    DELETE_TOOLS,
    GAPS,
    ICON_CHARACTERS,
    NAME,
    PROPER_NOUNS,
    SOLID_ALERTS,
    STAGE_CLASSES,
    TITLE_SMALL_WORDS,
    WINDOW_BREAKPOINTS,
  } from "#lib/styleguide/rules.js";
  import { notify } from "#lib/utils.js";

  // Written out whole, so Tailwind sees them
  const GAP_CLASS: Record<number, string> = { 1: "gap-1", 2: "gap-2", 3: "gap-3", 4: "gap-4" };

  const spins = (i: Icon) => i.name === "spinner" && "animate-spin";

  async function tryAsking(deletes: boolean) {
    const yes = await ask(
      deletes
        ? {
            message: "Delete Front porch?",
            detail: "Three projects use it.",
            yes: "Delete",
            deletes,
          }
        : {
            message: "Leave without saving your changes to the layout?",
            yes: "Leave",
            no: "Stay",
          },
    );
    notify(yes ? "You said yes" : "You said no", "info");
  }
</script>

{#snippet weights(rows: Measured[], used: "regular" | "duotone")}
  <table class="table-sm table w-auto">
    <tbody>
      {#each rows as row (row.regular.name)}
        <tr>
          <td class="font-mono text-xs">{row.regular.name}</td>
          <td>{row.traced}%</td>
          <td>{@render pair(row.regular, row.duotone, used)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}

{#snippet pair(regular: Icon, duotone: Icon, used: "regular" | "duotone")}
  <span class="inline-flex gap-2">
    <span
      class={[
        "inline-flex rounded-sm p-1",
        used === "regular" && "bg-primary text-primary-content",
      ]}>
      <regular.icon class="size-6" />
    </span>
    <span
      class={[
        "inline-flex rounded-sm p-1",
        used === "duotone" && "bg-primary text-primary-content",
      ]}>
      <duotone.icon class="size-6" />
    </span>
  </span>
{/snippet}

<div class="flex flex-col gap-4 p-4">
  <div>
    <h1 class="text-2xl font-bold">Style Guide</h1>
    <p class="text-base-content/70">
      For people changing {NAME}: how its pages look and read. The reasons are in
      docs/internals/StyleGuide.md, and src/lib/styleguide/styleguide.test.ts checks the rules
      marked "Checked" on every commit.
    </p>
  </div>

  <Panel title="Icons">
    <div class="flex flex-col gap-6">
      <p>
        Phosphor only, through unplugin-icons: <code>
          import PhTrashDuotone from "~icons/ph/trash-duotone"
        </code>. Never a character like {ICON_CHARACTERS.slice(0, 4).join(" ")}.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>

      <section class="flex flex-col gap-3">
        <h3 class="font-semibold">One icon per action</h3>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2">
          {#each ACTIONS as a (a.action)}
            <div class="bg-base-200 flex flex-col gap-2 rounded-lg p-3">
              <div class="font-semibold">{a.action}</div>
              <div class="flex flex-wrap items-center gap-3">
                {#each a.icons as i (i.name)}
                  <span class="inline-flex items-center gap-1">
                    <i.icon class={["size-7", spins(i)]} />
                    <span class="font-mono text-xs">{i.name}</span>
                  </span>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="font-semibold">
          Weight: duotone unless the tint is a box
          <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p class="text-base-content/70 text-sm">
          "Traced" is how much of the duotone tint's edge has a line within 3px, at 128px. {TRACED_THRESHOLD}%
          or more is duotone. The weight in use is highlighted: regular on the left, duotone on
          the right.
        </p>
        <div class="flex flex-wrap gap-4">
          <div class="bg-base-200 rounded-lg p-3">
            <h4 class="mb-2 font-semibold">Just over the line: duotone</h4>
            {@render weights(NEAR_THRESHOLD, "duotone")}
          </div>
          <div class="bg-base-200 rounded-lg p-3">
            <h4 class="mb-2 font-semibold">Under the line: regular</h4>
            {@render weights(BOX_TINT, "regular")}
          </div>
          <div class="bg-base-200 rounded-lg p-3">
            <h4 class="mb-2 font-semibold">Exceptions</h4>
            <table class="table-sm table w-auto">
              <tbody>
                {#each STRUCTURAL as s (s.icon.name)}
                  <tr>
                    <td class="font-mono text-xs">{s.icon.name}</td>
                    <td class="text-sm">Structural: {s.why}</td>
                    <td>{@render pair(s.icon, s.rule, "regular")}</td>
                  </tr>
                {/each}
                {#each FAMILY as f (f.icon.name)}
                  <tr>
                    <td class="font-mono text-xs">{f.icon.name}</td>
                    <td class="text-sm">Family, matching {f.partner}: {f.why}</td>
                    <td>{@render pair(f.icon, f.rule, "regular")}</td>
                  </tr>
                {/each}
                {#each BOLD as b (b.icon.name)}
                  <tr>
                    <td class="font-mono text-xs">{b.icon.name}</td>
                    <td class="text-sm">Bold: {b.why}</td>
                    <td>
                      <span class="bg-primary text-primary-content inline-flex rounded-sm p-1">
                        <b.icon.icon class="size-6" />
                      </span>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-3">
        <h3 class="font-semibold">
          In use, by area <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        {#each USES as area (area.area)}
          <div>
            <h4 class="mb-2 text-sm font-semibold">{area.area}</h4>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
              {#each area.icons as icon (icon.name)}
                <div class="bg-base-200 flex items-start gap-3 rounded-lg p-3">
                  <icon.icon class={["size-8 shrink-0", spins(icon)]} />
                  <div class="min-w-0">
                    <div class="font-mono text-xs break-all">{icon.name}</div>
                    <div class="text-base-content/70 text-sm">{icon.use}</div>
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/each}
      </section>
    </div>
  </Panel>

  <Panel title="Buttons">
    <div class="flex flex-col gap-6">
      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Colour <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p>
          <code>btn-primary</code> for the one main thing to do in a page or dialog, such as
          New, Upload, Save or Create. <code>btn-secondary</code>, pink, is for anything that
          changes the real lights straight away: Play, Stop, Start the scheduler, Start test,
          Try, and Bake and play. Every button like that is pink, and nothing else is. The
          editor's own Play stays plain, as it only plays in the browser. Everything else is
          plain, or ghost in a dense row. No neutral or accent. Red is only
          <code>Delete</code>, below.
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-primary btn-sm"><PhPlusCircleDuotone /> New playlist</button>
          <button class="btn btn-secondary btn-sm"><PhPlayDuotone /> Play</button>
          <button class="btn btn-sm"><PhPencilSimpleDuotone /> Edit</button>
          <button class="btn btn-ghost btn-xs btn-square" aria-label="Remove">
            <PhXBold />
          </button>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Size <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p>
          <code>btn-sm</code> is the normal size, and <code>btn-xs</code> is for dense rows and
          toolbars. A button beside a full-size input is full size, to line up with it: joined
          with
          <code>join-item</code>, or listed in BESIDE_AN_INPUT ({BESIDE_AN_INPUT.map(
            (b) => b.label,
          ).join(", ")}).
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-sm"><PhPlayDuotone /> Play</button>
          <button class="btn btn-xs"><PhPlayDuotone /> Play in a row</button>
          <div class="join">
            <input class="input join-item" placeholder="An input" />
            <button class="btn join-item">Beside it</button>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Only an icon <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p>
          Square, with an <code>aria-label</code> saying what it does. Add a <code>title</code> for
          a tooltip if it isn't obvious.
        </p>
        <div class="flex gap-2">
          <button class="btn btn-sm btn-square" aria-label="Refresh">
            <PhArrowsClockwise />
          </button>
          <button class="btn btn-ghost btn-xs btn-square" aria-label="Remove">
            <PhXBold />
          </button>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Deleting <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p>
          Always the <code>Delete</code> component: a red outline, asking "Are you sure?" on the
          first press, when it turns solid. Only the trash icon's tools are listed elsewhere ({DELETE_TOOLS.map(
            (t) => t.file,
          ).join(", ")}). Press them: nothing's deleted here.
        </p>
        <div class="flex flex-wrap items-center gap-4">
          <div class="flex flex-col items-start gap-1">
            <Delete ondelete={() => notify("Deleted", "info")} />
            <span class="text-base-content/70 text-xs">Normal: asks first</span>
          </div>
          <div class="flex flex-col items-start gap-1">
            <Delete
              text="Delete layer"
              confirm={false}
              ondelete={() => notify("Deleted", "info")} />
            <span class="text-base-content/70 text-xs">confirm=false: undo brings it back</span>
          </div>
          <div class="flex flex-col items-start gap-1">
            <Delete yes text="Delete anyway" ondelete={() => notify("Deleted", "info")} />
            <span class="text-base-content/70 text-xs">
              yes: the answer to a question asked
            </span>
          </div>
          <div class="flex flex-col items-start gap-1">
            <Delete
              dense
              size="xs"
              showText={false}
              aria-label="Delete Front porch"
              ondelete={() => notify("Deleted", "info")} />
            <span class="text-base-content/70 text-xs">dense, icon only: in a row</span>
          </div>
        </div>
      </section>
    </div>
  </Panel>

  <Panel title="Asking First">
    <div class="flex flex-col gap-3">
      <p>
        <code>Delete</code> asks for itself. Anything else asks with <code>await ask(…)</code>,
        which shows {NAME}'s own dialog, never the browser's <code>confirm()</code>. Pages with
        unsaved changes call <code>guardLeaving()</code>. When deleting would break something
        that uses it, say what, with "Delete anyway" and "Keep it".
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <div class="flex gap-2">
        <button class="btn btn-sm" onclick={() => tryAsking(false)}>Ask about leaving</button>
        <button class="btn btn-sm" onclick={() => tryAsking(true)}>Ask about deleting</button>
      </div>
    </div>
  </Panel>

  <Panel title="Errors">
    <div class="flex flex-col gap-3">
      <p>
        Calls go through <code>lib/api.ts</code>: <code>got(result, what)</code> for data,
        <code>done(result, what)</code> for a change, and <code>failed(what, error)</code> for
        anything else. Each says "Couldn't <i>what</i>: why", in red, for 8 seconds. Shared
        lists load with <code>loadLayout()</code>, <code>loadSequences()</code> and the rest.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <div class="flex gap-2">
        <button
          class="btn btn-sm"
          onclick={() => failed("save Santa", { error: "The disk is full" })}>
          Show a problem
        </button>
      </div>
    </div>
  </Panel>

  <Panel title="Wording">
    <div class="flex flex-col gap-6">
      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Checked <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <ul class="list-inside list-disc">
          <li>The app is always written {NAME}.</li>
          <li>
            British spelling: {Object.entries(BRITISH)
              .slice(0, 6)
              .map(([us, uk]) => `${uk}, not ${us}`)
              .join("; ")}, and so on.
          </li>
          <li>An ellipsis is one character: "Loading…", not "Loading...".</li>
          <li>
            Title Case for the names of places: page titles, panel titles and the sidebar. Small
            words ({TITLE_SMALL_WORDS.join(", ")}) stay lower case unless they come first.
          </li>
          <li>
            Sentence case for buttons and everything else. Names keep their capitals ({PROPER_NOUNS.join(
              ", ",
            )}), and so do words in capitals, like API.
          </li>
          <li>
            Delete when something goes for good: a file, a layer, a group, a 3D model. Remove
            when it's taken out of what you're editing: a point, a colour, a playlist entry.
            Remove uses x-bold, and isn't red.
          </li>
        </ul>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-semibold">
          Nothing there yet <span class="badge badge-success badge-sm">Checked</span>
        </h3>
        <p>
          <code>Empty</code>: what's missing, then how to make one if there's a button for it.
        </p>
        <Empty>No playlists yet. Press New playlist to make one.</Empty>
      </section>
    </div>
  </Panel>

  <Panel title="Colours and Badges">
    <div class="flex flex-col gap-3">
      <p>
        <span class="text-error font-semibold">error</span>: failed, or deletes for good.
        <span class="text-warning font-semibold">warning</span>: needs attention.
        <span class="text-success font-semibold">success</span>: done, or all is well.
        <span class="text-info font-semibold">info</span>: worth knowing.
        <span class="text-primary font-semibold">primary</span>: the main action, and what's
        chosen. Greys come from <code>text-base-content/70</code>, never
        <code>text-gray-*</code>, so they follow the theme.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <p>
        Only daisyUI theme colours, with an opacity where needed. No Tailwind palette colours,
        and no made-up ones like <code>text-[#00ff99]</code>. The exception is the stage, the
        dark backdrop behind the lights, which stays dark in every theme.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <ul class="list-disc pl-6">
        {#each STAGE_CLASSES as s (s.why)}
          <li><code>{s.classes.join(" ")}</code>: {s.why}</li>
        {/each}
      </ul>
      <div class="flex flex-wrap items-center gap-1 rounded-lg bg-neutral-900 p-2">
        {#each Object.entries(STAGE) as [name, colour] (name)}
          <span class="badge badge-sm border-0 bg-neutral-900/70 text-neutral-200">
            <span style:color={colour}>●</span>
            {name}
          </span>
        {/each}
      </div>
      <p>
        What's drawn on the stage uses <code>STAGE</code> from <code>lib/stage.ts</code>, above,
        so legends match the lights. Other colours in code are values, listed in COLOUR_VALUES: {COLOUR_VALUES.map(
          (v) => `${v.value} (${v.why})`,
        ).join("; ")}.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <p>
        Classes, not custom styles: <code>style=</code> only for values worked out as the page
        runs, an arbitrary property like <code>[image-rendering:pixelated]</code> when Tailwind
        has nothing, and no <code>&lt;style&gt;</code> blocks.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <div class="flex flex-wrap items-center gap-1">
        <span class="badge badge-error badge-sm">Failed</span>
        <span class="badge badge-warning badge-sm">Not wired</span>
        <span class="badge badge-success badge-sm">Done</span>
        <span class="badge badge-info badge-sm">Worth knowing</span>
        <span class="badge badge-ghost badge-sm">Neutral</span>
        <span class="badge badge-warning badge-xs">In a dense row</span>
      </div>
      <p>
        Badges are <code>badge-sm</code>, or <code>badge-xs</code> in a dense row. Alerts are
        soft, except notifications ({SOLID_ALERTS.map((a) => a.why).join("; ")}).
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <div class="flex flex-col gap-2">
        <div class="alert alert-error alert-soft">Couldn't save the layout.</div>
        <div class="alert alert-warning alert-soft">Three projects use this picture.</div>
        <div class="alert alert-info alert-soft">Baking replaces the playlist.</div>
        <div class="alert alert-success alert-soft">Everything's the same on both.</div>
      </div>
    </div>
  </Panel>

  <Panel title="Layout">
    <div class="flex flex-col gap-3">
      <p>
        From <code>lg</code> up, the sidebar takes 20rem, so page layouts use container
        breakpoints, which follow the room the page has: <code>@3xl:</code> for
        <code>md:</code>, <code>@5xl:</code> for <code>lg:</code>, <code>@7xl:</code> for
        <code>xl:</code>. <code>sm:</code> is fine, for phones.
        <span class="badge badge-success badge-sm">Checked</span>
      </p>
      <ul class="list-disc pl-6">
        {#each WINDOW_BREAKPOINTS as w (w.file)}
          <li><code>{w.file}</code>: {w.why}</li>
        {/each}
      </ul>
      <p>
        In a row, a long name truncates rather than pushing the rest onto a second line:
        <code>min-w-0 flex-1 truncate</code> with a <code>title</code>, and
        <code>shrink-0</code> on what follows.
      </p>
      <div class="border-base-300 flex max-w-md items-center gap-2 rounded-lg border p-2">
        <span
          class="min-w-0 flex-1 truncate"
          title="Birthday Parade - The Parade Returns.mixdown.wav">
          Birthday Parade - The Parade Returns.mixdown.wav
        </span>
        <span class="text-base-content/70 shrink-0 text-sm">0:12 · 1.11 MB</span>
        <button class="btn btn-secondary btn-sm shrink-0"><PhPlayDuotone /> Play</button>
      </div>
    </div>
  </Panel>

  <Panel title="Spacing">
    <div class="flex flex-col gap-3">
      <p>
        Four gaps, and no others, across and down alike. Menus have <code>gap-1</code> between
        their items. <span class="badge badge-success badge-sm">Checked</span>
      </p>
      {#each GAPS as gap (gap.step)}
        <div class="flex items-center gap-4">
          <code class="w-12">gap-{gap.step}</code>
          <div class={["flex", GAP_CLASS[gap.step]]}>
            {#each [1, 2, 3] as n (n)}
              <span class="bg-primary/40 size-6 rounded-sm"></span>
            {/each}
          </div>
          <span class="text-sm">{gap.for}</span>
        </div>
      {/each}
    </div>
  </Panel>

  <Panel title="Building Blocks">
    <ul class="list-inside list-disc">
      <li><code>Panel</code>: every section of a page, with a Title Case title.</li>
      <li>
        <code>FormDialog</code>: making or editing one thing in a list, with Save and Delete.
      </li>
      <li><code>Delete</code>: deleting anything.</li>
      <li><code>Empty</code>: a list with nothing in it yet.</li>
      <li><code>ask()</code> and <code>guardLeaving()</code>: asking first.</li>
    </ul>
  </Panel>
</div>
