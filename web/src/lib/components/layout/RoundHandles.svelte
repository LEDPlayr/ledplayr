<script lang="ts">
  import type { Group } from "three";
  import type { Round } from "#lib/shapes/round.js";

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
  import { roundWires, surfacePoint } from "#lib/shapes/round.js";

  /**
   * Handles for dragging a round shape's outline. They go inside the model's
   * group, and stay on its right-hand edge as the camera moves around it.
   */
  interface Props {
    shape: Round;
    group: Group;
    snap: boolean;
    /** `amend` is set when this carries on from the last change */
    onChange: (shape: Round, amend: boolean) => void;
  }
  const { shape, group, snap, onChange }: Props = $props();

  const { camera, dom, invalidate } = useThrelte();

  /** How close to a handle the pointer has to be, in pixels */
  const GRAB_DISTANCE = 16;
  /** Too close to edge-on for dragging up and down to make sense */
  const EDGE_ON = 0.2;

  /** Which side of the shape the handles are on, in degrees */
  let angle = $state(90);
  let hovered: number | undefined = $state();
  let drag: { index: number; changed: boolean; height: number; radius: number } | undefined;

  const handles = $derived(shape.outline.map((p) => surfacePoint(p, shape.depth, angle)));
  const edge = $derived.by(() => {
    const winding = { type: "strands" as const, counts: [1] };
    const [wire] = roundWires({ ...shape, winding, start: angle, sweep: 360 });
    return new BufferGeometry().setFromPoints(wire.points);
  });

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
    handles.forEach((handle, i) => {
      const p = group.localToWorld(handle.clone()).project(camera.current);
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

  /** The height and radius under the pointer */
  function positionAt(e: PointerEvent, index: number) {
    const rect = dom.getBoundingClientRect();
    const pointer = new Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    );
    const raycaster = new Raycaster();
    raycaster.setFromCamera(pointer, camera.current);
    const ray = raycaster.ray.applyMatrix4(group.matrixWorld.clone().invert());

    const outwards = surfacePoint({ height: 0, radius: 1 }, shape.depth, angle);
    const up = new Vector3(0, 1, 0);
    const normal = outwards.clone().cross(up).normalize();
    const { height } = shape.outline[index];
    // From above, the pointer can only say how wide it is
    const flat = Math.abs(ray.direction.dot(normal)) < EDGE_ON;
    const plane = flat ? new Plane(up, -height) : new Plane(normal, 0);

    const p = ray.intersectPlane(plane, new Vector3());
    if (!p) return undefined;
    return { height: flat ? height : p.y, radius: p.dot(outwards) / outwards.lengthSq() };
  }

  // These run before anything else sees the pointer, so dragging a handle doesn't
  // also move the camera
  function down(e: PointerEvent) {
    const index = e.button === 0 && e.isPrimary ? handleAt(e) : undefined;
    const position = index !== undefined && positionAt(e, index);
    if (index === undefined || !position) return;
    e.stopPropagation();

    // Don't jump if it wasn't grabbed exactly in the middle
    const point = shape.outline[index];
    drag = {
      index,
      changed: false,
      height: point.height - position.height,
      radius: point.radius - position.radius,
    };
  }

  function move(e: PointerEvent) {
    if (!drag) {
      hovered = e.buttons === 0 ? handleAt(e) : undefined;
      dom.style.cursor = hovered === undefined ? "" : "grab";
      return;
    }
    if (!e.isPrimary) return;
    e.stopPropagation();

    const { index } = drag;
    const position = positionAt(e, index);
    if (!position) return;
    // Snapping goes by width, so a step is half as much for a radius
    const step = snap ? 0.05 : 0.002;
    const round = (v: number, to: number) => Number((Math.round(v / to) * to).toFixed(4));
    const point = {
      height: round(position.height + drag.height, step),
      radius: Math.max(0, round(position.radius + drag.radius, step / 2)),
    };
    const old = shape.outline[index];
    if (point.height === old.height && point.radius === old.radius) return;
    onChange({ ...shape, outline: shape.outline.with(index, point) }, drag.changed);
    drag.changed = true;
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
  <T is={edge} />
  <T.LineBasicMaterial color="#ffffff" depthTest={false} transparent opacity={0.6} />
</T.Line>

{#each handles as handle, i (i)}
  <T.Points position={handle.toArray()} renderOrder={4}>
    <T.BufferGeometry
      oncreate={(g) => {
        g.setFromPoints([new Vector3()]);
      }} />
    <T
      is={LightMarkerMaterial}
      size={1}
      color={i === hovered ? "#ffffff" : "#38bdf8"}
      depthTest={false}
      transparent
      toneMapped={false} />
  </T.Points>
{/each}
