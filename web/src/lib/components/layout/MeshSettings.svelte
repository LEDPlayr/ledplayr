<script lang="ts">
  import type { Mesh, NewMesh } from "#lib/client/index.js";

  import PhUploadSimple from "~icons/ph/upload-simple";

  import { MathUtils } from "three";

  import { ask } from "#lib/ask.svelte.js";
  import { delMesh, fileUpload, updateMesh } from "#lib/client/index.js";
  import Delete from "#lib/components/Delete.svelte";
  import { meshVersion } from "#lib/stores.js";
  import { notify } from "#lib/utils.js";

  /**
   * The house, and anything else around the lights, as 3D meshes. Changes are saved
   * straight away, not with the layout.
   */
  interface Props {
    meshes: Mesh[];
    /** Called after anything changes, to load the meshes again */
    onChange: () => Promise<void>;
  }
  const { meshes, onChange }: Props = $props();

  let busy = $state(false);

  const AXES = ["x", "y", "z"] as const;
  const PLAIN: Omit<NewMesh, "name"> = {
    pos_x: 0,
    pos_y: 0,
    pos_z: 0,
    rot_x: 0,
    rot_y: 0,
    rot_z: 0,
    scale_x: 1,
    scale_y: 1,
    scale_z: 1,
    gamma: 1,
  };

  const settings = ({ id: _, ...mesh }: Mesh): NewMesh => mesh;

  async function upload(file: File): Promise<boolean> {
    const { error } = await fileUpload({ body: { file } });
    if (error) notify(`Couldn't upload ${file.name}: ${error.error}`, "error", 8000);
    return !error;
  }

  /** Add a mesh, or replace one and keep where it was put */
  async function choose(input: HTMLInputElement, replacing?: Mesh) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy) return;
    // A file with the same name replaces that mesh, so keep where it was put
    const named = meshes.find((m) => m.name === file.name);
    if (!replacing && named) {
      const yes = await ask({
        message: `Replace ${file.name}?`,
        detail: "The new one keeps where it was put.",
        yes: "Replace it",
      });
      if (!yes) return;
      replacing = named;
    }
    busy = true;
    try {
      if (!(await upload(file))) return;
      const kept = replacing ? settings(replacing) : PLAIN;
      await updateMesh({ path: { mesh: file.name }, body: { ...kept, name: file.name } });
      if (replacing && replacing.name !== file.name) {
        await delMesh({ path: { mesh: replacing.name } });
      }
      // Load the list first, so a file that's gone isn't asked for again
      await onChange();
      meshVersion.update((v) => v + 1);
    } finally {
      busy = false;
    }
  }

  async function set(mesh: Mesh, field: keyof NewMesh, input: HTMLInputElement) {
    const value = field.startsWith("rot")
      ? MathUtils.degToRad(input.valueAsNumber)
      : input.valueAsNumber;
    if (!Number.isFinite(value) || (field === "gamma" && value <= 0)) return;
    const { error } = await updateMesh({
      path: { mesh: mesh.name },
      body: { ...settings(mesh), [field]: value },
    });
    if (error) notify(error.error ?? "The house couldn't be changed", "error");
    await onChange();
  }

  /** Deletes the mesh. The last one asks first in a dialog, as tracing needs it. */
  async function remove(mesh: Mesh) {
    const yes =
      meshes.length > 1 ||
      (await ask({
        message: `Delete ${mesh.name}?`,
        detail: "It's the only mesh, and tracing needs something to click on.",
        yes: "Delete",
        deletes: true,
      }));
    if (!yes) return;
    await delMesh({ path: { mesh: mesh.name } });
    await onChange();
  }

  const shown = (mesh: Mesh, field: keyof NewMesh) => {
    const value = Number(mesh[field]);
    return String(
      Number((field.startsWith("rot") ? MathUtils.radToDeg(value) : value).toFixed(3)),
    );
  };
</script>

<div class="flex flex-col gap-3">
  <p class="text-sm opacity-70">
    The house, and anything else around the lights, as .glb files to put the lights on and trace
    along. Changes are saved straight away.
  </p>

  {#each meshes as mesh (mesh.name)}
    <div class="border-base-300 flex flex-col gap-2 border-b pb-3">
      <span class="truncate font-semibold" title={mesh.name}>{mesh.name}</span>
      {#each [{ part: "pos", title: "Position (m)", step: 0.01 }, { part: "rot", title: "Turned (°)", step: 1 }, { part: "scale", title: "Scale", step: 0.01 }] as const as { part, title, step } (part)}
        <fieldset class="fieldset py-0">
          <legend class="fieldset-legend">{title}</legend>
          <div class="grid grid-cols-3 gap-2">
            {#each AXES as axis (axis)}
              {@const field = `${part}_${axis}` as const}
              <label class="input input-sm">
                <span class="uppercase opacity-60">{axis}</span>
                <input
                  type="number"
                  {step}
                  aria-label={`${mesh.name} ${title} ${axis}`}
                  value={shown(mesh, field)}
                  onchange={(e) => set(mesh, field, e.currentTarget)} />
              </label>
            {/each}
          </div>
        </fieldset>
      {/each}
      <label class="fieldset py-0">
        <span class="fieldset-legend">Gamma</span>
        <input
          type="number"
          class="input input-sm"
          min="0.1"
          max="5"
          step="0.1"
          aria-label={`${mesh.name} gamma`}
          value={shown(mesh, "gamma")}
          onchange={(e) => set(mesh, "gamma", e.currentTarget)} />
        <span class="label">1 shows the colours as they are. More darkens them.</span>
      </label>
      <div class="grid grid-cols-2 gap-2">
        <label class={["btn btn-sm", busy && "btn-disabled"]}>
          <PhUploadSimple />
          Replace
          <input
            type="file"
            accept=".glb,.gltf"
            class="hidden"
            aria-label={`Replace ${mesh.name}`}
            onchange={(e) => choose(e.currentTarget, mesh)} />
        </label>
        <Delete confirm={meshes.length > 1} ondelete={() => remove(mesh)} />
      </div>
    </div>
  {/each}
  <label class={["btn btn-sm", busy && "btn-disabled"]}>
    <PhUploadSimple />
    {busy ? "Uploading…" : meshes.length === 0 ? "Add the house" : "Add another mesh"}
    <input
      type="file"
      accept=".glb,.gltf"
      class="hidden"
      aria-label="Add a mesh"
      onchange={(e) => choose(e.currentTarget)} />
  </label>
</div>
