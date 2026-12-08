<script lang="ts">
  import type { Grid } from "#lib/shapes/grid.js";
  import type { Shape, WiredShape } from "#lib/shapes/shape.js";

  import { MathUtils } from "three";

  import NumberField from "#lib/components/layout/NumberField.svelte";
  import { countsOf, measure, setCounts } from "#lib/shapes/shape.js";
  import { countForSpacing, spacing } from "#lib/shapes/wire.js";

  /** Shows how far apart the lights are, and works out how many to have */
  interface Props {
    shape: Exclude<WiredShape, Grid>;
    maxLights: number;
    onChange: (shape: Shape) => void;
  }
  const { shape, maxLights, onChange }: Props = $props();

  const counts = $derived(countsOf(shape));
  const sizes = $derived(measure(shape));
  const gaps = $derived(
    sizes
      .map((s, i) => spacing(s.length, s.closed, counts[i]))
      .filter((gap) => gap !== undefined)
      .map((gap) => gap * 1000),
  );
  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const closest = $derived(Math.round(Math.min(...gaps)));
  const furthest = $derived(Math.round(Math.max(...gaps)));

  function change(gap: number) {
    const fitted = sizes.map((s) =>
      MathUtils.clamp(countForSpacing(s.length, s.closed, gap / 1000), 1, maxLights),
    );
    // Keep them all the same if they were before
    const same = counts.every((c) => c === counts[0]);
    onChange(setCounts(shape, same ? fitted.map(() => Math.round(average(fitted))) : fitted));
  }
</script>

<NumberField
  label="Spacing (mm)"
  value={gaps.length > 0 ? average(gaps) : undefined}
  min={1}
  digits={1}
  onChange={change} />
<p class="opacity-60">
  {#if furthest > closest}
    Lights are {closest} to {furthest}mm apart.
  {/if}
  Change the spacing to work out the number of lights.
</p>
