<script lang="ts">
  import type { Group } from "three";
  import type { Handle } from "#lib/shapes/handles.js";
  import type { Shape } from "#lib/shapes/shape.js";

  import { T, useTask, useThrelte } from "@threlte/core";
  import {
    BufferGeometry,
    MathUtils,
    Plane,
    Quaternion,
    Raycaster,
    Vector2,
    Vector3,
  } from "three";

  import { LightMarkerMaterial } from "#lib/lightMaterial.js";
  import { guideOf, handlesOf } from "#lib/shapes/handles.js";
  import { STAGE } from "#lib/stage.js";

  /** Handles for dragging a shape's settings. They go inside the model's group. */
  interface Props {
    shape: Shape;
    group: Group;
    snap: boolean;
    /** Where the house is under the pointer, to put points on, in world space */
    surface?: (e: PointerEvent) => Vector3 | undefined;
    /** `amend` is set when this carries on from the last change */
    onChange: (shape: Shape, amend: boolean) => void;
  }
  const { shape, group, snap, surface, onChange }: Props = $props();

  const { camera, dom, invalidate } = useThrelte();

  /** How close to a handle the pointer has to be, in pixels */
  const GRAB_DISTANCE = 16;
  /** Closer to edge-on than this, dragging would go too far to control */
  const EDGE_ON = 0.35;

  /** Which side of the model is on the right, in degrees */
  let angle = $state(90);
  let hovered: number | undefined = $state();
  let drag:
    | { index: number; changed: boolean; plane: Plane; offset: Vector3; last: Vector3 }
    | undefined;

  const handles = $derived(handlesOf(shape, angle));
  const guide = $derived(new BufferGeometry().setFromPoints(guideOf(shape, angle)));

  useTask(
    () => {
      if (drag) return;
      const right = new Vector3(1, 0, 0)
        .applyQuaternion(camera.current.quaternion)
        .applyQuaternion(group.getWorldQuaternion(new Quaternion()).invert());
      const next = MathUtils.radToDeg(Math.atan2(right.x, right.z));
      if (Math.abs(next - angle) > 0.1) {
        angle = next;
        invalidate();
      }
    },
    { autoInvalidate: false },
  );

  function handleAt(e: PointerEvent): number | undefined {
    if (!(e.target instanceof Node) || !dom.contains(e.target)) return undefined;
    const rect = dom.getBoundingClientRect();
    let nearest: number | undefined;
    let nearestDistance = GRAB_DISTANCE;
    handles.forEach(({ position }, i) => {
      const p = group.localToWorld(position.clone()).project(camera.current);
      if (p.z < -1 || p.z > 1) return;
      const x = rect.left + ((p.x + 1) / 2) * rect.width;
      const y = rect.top + ((1 - p.y) / 2) * rect.height;
      const distance = Math.hypot(x - e.clientX, y - e.clientY);
      if (distance < nearestDistance) {
        nearest = i;
        nearestDistance = distance;
      }
    });
    return nearest;
  }

  /** Everything the pointer is over, relative to the model */
  function rayAt(e: PointerEvent) {
    const rect = dom.getBoundingClientRect();
    const pointer = new Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    );
    const raycaster = new Raycaster();
    raycaster.setFromCamera(pointer, camera.current);
    return raycaster.ray.applyMatrix4(group.matrixWorld.clone().invert());
  }

  /** The surface to slide a handle along, given which way the user is looking */
  function planeFor({ position, normals }: Handle, direction: Vector3): Plane {
    const facing = (normal: Vector3) => Math.abs(direction.dot(normal));
    const normal =
      normals.find((n) => facing(n) > EDGE_ON) ??
      normals.reduce((a, b) => (facing(b) > facing(a) ? b : a));
    return new Plane().setFromNormalAndCoplanarPoint(normal, position);
  }

  // These run before anything else sees the pointer, so dragging a handle doesn't
  // also move the camera
  function down(e: PointerEvent) {
    const index = e.button === 0 && e.isPrimary ? handleAt(e) : undefined;
    if (index === undefined) return;
    const handle = handles[index];
    const ray = rayAt(e);
    const plane = planeFor(handle, ray.direction);
    const grabbed = ray.intersectPlane(plane, new Vector3());
    if (!grabbed) return;
    e.stopPropagation();

    // Don't jump if it wasn't grabbed exactly in the middle
    const offset = handle.position.clone().sub(grabbed);
    drag = { index, changed: false, plane, offset, last: handle.position };
  }

  function move(e: PointerEvent) {
    if (!drag) {
      hovered = e.buttons === 0 ? handleAt(e) : undefined;
      dom.style.cursor = hovered === undefined ? "" : "grab";
      return;
    }
    if (!e.isPrimary) return;
    e.stopPropagation();

    const handle = handles[drag.index];
    const onHouse = handle.onSurface ? surface?.(e) : undefined;
    const to = onHouse
      ? group.worldToLocal(onHouse)
      : rayAt(e).intersectPlane(drag.plane, new Vector3())?.add(drag.offset);
    if (!to) return;
    const step = snap && !onHouse ? 0.05 : 0.002;
    const next = handle.move(to, (v) => Number((Math.round(v / step) * step).toFixed(4)));
    const position = handlesOf(next, angle)[drag.index].position;
    if (position.distanceTo(drag.last) < 1e-6) return;
    onChange(next, drag.changed);
    drag.changed = true;
    drag.last = position;
  }

  function up() {
    drag = undefined;
  }

  $effect(() => () => {
    dom.style.cursor = "";
  });
</script>

<svelte:window
  onpointerdowncapture={down}
  onpointermovecapture={move}
  onpointerupcapture={up}
  onpointercancelcapture={up} />

<T.Line renderOrder={3}>
  <T is={guide} />
  <T.LineBasicMaterial color={STAGE.bright} depthTest={false} transparent opacity={0.6} />
</T.Line>

{#each handles as handle, i (i)}
  <T.Points position={handle.position.toArray()} renderOrder={4}>
    <T.BufferGeometry
      oncreate={(g) => {
        g.setFromPoints([new Vector3()]);
      }} />
    <T
      is={LightMarkerMaterial}
      size={1}
      color={i === hovered ? STAGE.bright : STAGE.member}
      depthTest={false}
      transparent
      toneMapped={false} />
  </T.Points>
{/each}
