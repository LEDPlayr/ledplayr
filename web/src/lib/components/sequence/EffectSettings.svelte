<script lang="ts">
  import type { Color, Pattern } from "#lib/client/index.js";
  import type { Setting } from "#lib/effects.js";
  import type { Palette } from "#lib/effects2d.js";

  import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
  import PhXBold from "~icons/ph/x-bold";

  import PaletteEditor from "#lib/components/sequence/PaletteEditor.svelte";
  import PicturePicker from "#lib/components/sequence/PicturePicker.svelte";
  import PatternPicker from "#lib/components/test/PatternPicker.svelte";
  import { getSetting, setSetting } from "#lib/effects.js";
  import { hexToRGB8, rgb8ToHex } from "#lib/utils.js";

  /** The settings of one effect, changed in place */
  interface Props {
    settings: Setting[];
    params: Record<string, unknown>;
    /** The project's lyrics tracks, for a face to sing */
    lyrics?: { id: string; name: string }[];
  }
  let { settings, params = $bindable(), lyrics = [] }: Props = $props();

  const get = (key: string) => getSetting(params, key);
  const set = (key: string, value: unknown) => setSetting(params, key, value);

  // Settings of one point, like `origin.x`, `origin.y` and `origin.z`, go on one row
  const rows = $derived(
    settings
      .filter((s) => !("unless" in s && s.unless && get(s.unless)))
      .reduce<Setting[][]>((rows, setting) => {
        const prefix = (s: Setting) => (s.key.includes(".") ? s.key.split(".")[0] : undefined);
        const last = rows.at(-1);
        if (last && prefix(setting) && prefix(last[0]) === prefix(setting)) last.push(setting);
        else rows.push([setting]);
        return rows;
      }, []),
  );
</script>

{#each rows as row (row[0].key)}
  <div
    class={row.length === 1
      ? "contents"
      : row.length === 2
        ? "grid grid-cols-2 gap-2"
        : "grid grid-cols-3 gap-2"}>
    {#each row as setting (setting.key)}
      {#if setting.kind === "color"}
        {@const value = get(setting.key) as Color | null}
        <div class="flex items-center gap-3">
          <label class="input input-sm grow cursor-pointer">
            <span class="label">{setting.label}</span>
            <input
              type="color"
              disabled={value === null}
              value={value ? rgb8ToHex(value) : "#000000"}
              oninput={(e) => set(setting.key, hexToRGB8(e.currentTarget.value))} />
          </label>
          {#if setting.optional}
            <label class="label cursor-pointer gap-1 text-sm" title="Show the layers below">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                checked={value === null}
                onchange={(e) =>
                  set(setting.key, e.currentTarget.checked ? null : { r: 0, g: 0, b: 0 })} />
              Clear
            </label>
          {/if}
        </div>
      {:else if setting.kind === "number"}
        <label class="input input-sm">
          <span class="label">{setting.label}</span>
          <input
            type="number"
            min={setting.min}
            max={setting.max}
            step={setting.step}
            value={get(setting.key) as number}
            oninput={(e) => {
              const value = e.currentTarget.valueAsNumber;
              if (!Number.isNaN(value)) set(setting.key, value);
            }} />
        </label>
      {:else if setting.kind === "choice"}
        {@const options = setting.options}
        <label class="select select-sm">
          <span class="label">{setting.label}</span>
          <select
            value={String(options.findIndex((o) => o.value === get(setting.key)))}
            onchange={(e) => set(setting.key, options[Number(e.currentTarget.value)].value)}>
            {#each options as option, i (option.value)}
              <option value={String(i)}>{option.label}</option>
            {/each}
          </select>
        </label>
      {:else if setting.kind === "toggle"}
        <label class="label cursor-pointer gap-2 text-sm">
          <input
            type="checkbox"
            class="toggle toggle-sm"
            checked={get(setting.key) === true}
            onchange={(e) => set(setting.key, e.currentTarget.checked)} />
          {setting.label}
        </label>
      {:else if setting.kind === "palette"}
        <PaletteEditor
          bind:palette={() => get(setting.key) as Palette, (v) => set(setting.key, v)} />
      {:else if setting.kind === "colors"}
        {@const list = get(setting.key) as Palette}
        <div class="flex flex-col gap-1">
          <span class="text-sm">Colours, one after another</span>
          <div class="flex flex-wrap items-center gap-2">
            {#each list as stop, i (i)}
              <div class="flex items-center">
                <input
                  type="color"
                  aria-label={`Colour ${i + 1}`}
                  class="h-8 w-10 cursor-pointer"
                  value={rgb8ToHex(stop.color)}
                  oninput={(e) =>
                    set(
                      setting.key,
                      list.with(i, { color: hexToRGB8(e.currentTarget.value) }),
                    )} />
                <button
                  class="btn btn-ghost btn-xs btn-square"
                  aria-label={`Remove colour ${i + 1}`}
                  disabled={list.length <= 1}
                  onclick={() => set(setting.key, list.toSpliced(i, 1))}>
                  <PhXBold />
                </button>
              </div>
            {/each}
            <button
              class="btn btn-xs"
              onclick={() =>
                set(setting.key, [
                  ...list,
                  { color: list.at(-1)?.color ?? { r: 255, g: 255, b: 255 } },
                ])}>
              <PhPlusCircleDuotone /> Add colour
            </button>
          </div>
        </div>
      {:else if setting.kind === "picture"}
        <PicturePicker
          label={setting.label}
          bind:value={() => (get(setting.key) as string) ?? "", (v) => set(setting.key, v)} />
      {:else if setting.kind === "lyrics"}
        <label class="select select-sm w-full">
          <span class="label">{setting.label}</span>
          <select
            bind:value={() => (get(setting.key) as string) ?? "", (v) => set(setting.key, v)}>
            {#if lyrics.length === 0}
              <option value="">No lyrics yet: add some under the timeline</option>
            {/if}
            {#each lyrics as track, i (track.id)}
              <!-- Unset follows the first track -->
              <option
                value={i === 0 && !lyrics.some((t) => t.id === get(setting.key))
                  ? get(setting.key)
                  : track.id}>
                {track.name}
              </option>
            {/each}
          </select>
        </label>
      {:else if setting.kind === "pattern"}
        <PatternPicker
          bind:pattern={() => get(setting.key) as Pattern, (v) => set(setting.key, v)} />
      {/if}
    {/each}
  </div>
{/each}
