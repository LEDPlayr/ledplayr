<script lang="ts">
  import type { AudioEnvelope } from "#lib/audioEnvelope.js";
  import type { Layout, Mesh, Scene } from "#lib/client/index.js";
  import type { ClipBoard, Pasted } from "#lib/clipEdit.js";
  import type { ClipModalTarget } from "#lib/components/sequence/ClipModal.svelte";
  import type { Tool } from "#lib/components/sequence/Timeline.svelte";
  import type { Edge } from "#lib/groupEdit.js";
  import type { Clip, SequenceProject } from "#lib/sequenceProject.js";
  import type { RulerUnits } from "#lib/timecode.js";

  import PhAlignLeftSimpleDuotone from "~icons/ph/align-left-simple-duotone";
  import PhAlignRightSimpleDuotone from "~icons/ph/align-right-simple-duotone";
  import PhArrowArcLeftDuotone from "~icons/ph/arrow-arc-left-duotone";
  import PhArrowArcRightDuotone from "~icons/ph/arrow-arc-right-duotone";
  import PhArrowLeft from "~icons/ph/arrow-left";
  import PhArrowSquareInDuotone from "~icons/ph/arrow-square-in-duotone";
  import PhArrowSquareOutDuotone from "~icons/ph/arrow-square-out-duotone";
  import PhClipboardTextDuotone from "~icons/ph/clipboard-text-duotone";
  import PhCopyDuotone from "~icons/ph/copy-duotone";
  import PhCursorDuotone from "~icons/ph/cursor-duotone";
  import PhFireDuotone from "~icons/ph/fire-duotone";
  import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
  import PhHandDuotone from "~icons/ph/hand-duotone";
  import PhLightbulbFilamentDuotone from "~icons/ph/lightbulb-filament-duotone";
  import PhMagnetDuotone from "~icons/ph/magnet-duotone";
  import PhMagnifyingGlassDuotone from "~icons/ph/magnifying-glass-duotone";
  import PhNotePencilDuotone from "~icons/ph/note-pencil-duotone";
  import PhPauseDuotone from "~icons/ph/pause-duotone";
  import PhPlayDuotone from "~icons/ph/play-duotone";
  import PhStackPlusDuotone from "~icons/ph/stack-plus-duotone";
  import PhTimerDuotone from "~icons/ph/timer-duotone";
  import PhTrashDuotone from "~icons/ph/trash-duotone";
  import PhUsersThreeDuotone from "~icons/ph/users-three-duotone";

  import { Canvas } from "@threlte/core";
  import { AnimationFrames } from "runed";
  import { onMount, untrack } from "svelte";

  import { emptyAudioEnvelope, loadProjectAudioEnvelope } from "#lib/audioEnvelope.js";
  import { bakeProject } from "#lib/bake.js";
  import { chapters, frameDifference, LOOP_JUMP } from "#lib/chapters.js";
  import {
    getProject,
    listMedia,
    listMeshes,
    listScenes,
    runSequence,
    saveProject,
  } from "#lib/client/index.js";
  import {
    addClips,
    copyClips,
    duplicateClips,
    loadClipBoard,
    placeBoard,
    removeClips,
    saveClipBoard,
  } from "#lib/clipEdit.js";
  import Panel from "#lib/components/Panel.svelte";
  import ClipModal from "#lib/components/sequence/ClipModal.svelte";
  import Timeline from "#lib/components/sequence/Timeline.svelte";
  import ToolButton from "#lib/components/ToolButton.svelte";
  import VirtualDisplay from "#lib/components/VirtualDisplay.svelte";
  import { alignToFrame, describeAligned } from "#lib/groupEdit.js";
  import { SnapshotHistory } from "#lib/history.svelte.js";
  import { importedFrames, loadImportedFrames } from "#lib/importedFrames.js";
  import { indexLayout, loadLayout } from "#lib/layout.js";
  import { loadProjectPatterns } from "#lib/patterns.js";
  import { addPhrases, removePhrases } from "#lib/phraseEdit.js";
  import { loadProjectPictures, picturesLoaded } from "#lib/pictureEffect.js";
  import { HEARTBEAT_MS, isOpen, popoutChannel, popoutWindowName } from "#lib/popout.js";
  import { composite } from "#lib/sequenceCompositor.js";
  import {
    activeAudioClip,
    changeFrameRate,
    FRAME_RATES,
    normalizeProject,
    totalFrames,
  } from "#lib/sequenceProject.js";
  import { historyKey, isPlayKey, isTyping } from "#lib/shortcuts.js";
  import { createPreviewChannel, patterns } from "#lib/stores.js";
  import { formatTime } from "#lib/timecode.js";
  import { newId, notify, updateStatus } from "#lib/utils.js";
  import { beforeNavigate, goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";

  const projectName = $derived(page.params.name ?? "");

  const channel = createPreviewChannel(page.params.name ?? "");

  let project: SequenceProject | undefined = $state();
  let history: SnapshotHistory<SequenceProject> | undefined = $state.raw();
  // While a clip is being dragged or resized, which is one change when it's let go
  let timelineBusy = $state(false);

  // Every change is recorded, whatever made it. Ones close together, like the moves of a
  // slider or typing in a field, are one step to undo.
  $effect(() => {
    if (!project || !history) return;
    const now = $state.snapshot(project) as SequenceProject;
    if (timelineBusy) return;
    untrack(() => history?.record(now, true));
  });

  function undo() {
    const restored = history?.undo();
    if (restored) project = restored;
  }

  function redo() {
    const restored = history?.redo();
    if (restored) project = restored;
  }

  function onkeydown(e: KeyboardEvent) {
    // A dialog's changes aren't in the project until it's saved
    if (!history || document.querySelector("dialog[open]")) return;
    if (isPlayKey(e)) {
      // Not clicking a button that has the focus, or scrolling the page
      e.preventDefault();
      togglePlaying();
      return;
    }
    if (isTyping(e)) return;
    const action = historyKey(e);
    if (action) {
      if (action === "undo") undo();
      else if (action === "redo") redo();
      else save();
      e.preventDefault();
      return;
    }

    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // Keys a focused button or link uses itself, and copying text that's selected
    const onControl = e.target instanceof Element && e.target.closest("button, a, summary");
    const copyingText = !!window.getSelection()?.toString();
    const any = selection.length > 0;
    if (ctrl && key === "c" && any && !copyingText) copySelection();
    else if (ctrl && key === "v" && clipBoard) paste();
    else if (ctrl && key === "d" && any) duplicateSelection();
    else if (!ctrl && (key === "delete" || key === "backspace") && any) deleteSelection();
    else if (!ctrl && key === "enter" && selection.length === 1 && !onControl) openSelection();
    else if (key === "escape" && any) selectedIds = [];
    else if (!ctrl && !e.altKey && key === "[" && any) alignSelection("start");
    else if (!ctrl && !e.altKey && key === "]" && any) alignSelection("end");
    else if (!ctrl && !e.altKey && key === "v") tool = "select";
    else if (!ctrl && !e.altKey && key === "h") tool = "pan";
    else if (!ctrl && !e.altKey && key === "m") timeline?.addMarker();
    else return;
    e.preventDefault();
  }

  beforeNavigate((navigation) => {
    if (!history?.dirty) return;
    // The browser asks for itself when leaving the app completely
    if (
      navigation.willUnload ||
      !confirm("Leave without saving your changes to the sequence?")
    ) {
      navigation.cancel();
    }
  });
  let layout: Layout | undefined = $state.raw();
  const index = $derived(layout && indexLayout(layout));
  let meshes: Mesh[] = $state([]);
  let scenes: Scene[] = $state([]);
  let mediaFiles: string[] = $state([]);

  let currentFrame = $state(0);
  // Snap and the ruler's units are remembered in the browser, as they were last left
  const SNAP_KEY = "editor-snap";
  const UNITS_KEY = "editor-ruler-units";
  let rulerUnits: RulerUnits = $state(
    globalThis.localStorage?.getItem(UNITS_KEY) === "seconds" ? "seconds" : "frames",
  );

  const usualRate = $derived(FRAME_RATES.some((r) => r.stepTimeMs === project?.step_time_ms));

  /** Moves everything to the nearest frame at the new rate, keeping it at the same time */
  function setFrameRate(stepTimeMs: number) {
    if (!project || stepTimeMs === project.step_time_ms) return;
    const was = project.step_time_ms;
    project = changeFrameRate($state.snapshot(project), stepTimeMs);
    currentFrame = Math.round((currentFrame * was) / stepTimeMs);
  }
  let playing = $state(false);
  let selectedSceneName = $state("");
  let sceneRef: ReturnType<typeof VirtualDisplay> | undefined = $state();

  // --- how much of the window the preview has, when the editor fills it ---
  const PREVIEW_HEIGHT_KEY = "editor-preview-height";
  const MIN_PREVIEW_PX = 120;
  /** Room kept for the timeline below the preview */
  const MIN_TIMELINE_PX = 240;
  let innerHeight = $state(typeof window === "undefined" ? 900 : window.innerHeight);
  let innerWidth = $state(typeof window === "undefined" ? 1280 : window.innerWidth);
  // Tailwind's lg, where the editor fills the window
  const isLarge = $derived(innerWidth >= 1024);
  let wantedPreviewHeight = $state(
    Number(globalThis.localStorage?.getItem(PREVIEW_HEIGHT_KEY)) || 360,
  );
  const previewHeight = $derived(
    Math.round(
      Math.max(
        MIN_PREVIEW_PX,
        Math.min(wantedPreviewHeight, innerHeight - MIN_TIMELINE_PX - 200),
      ),
    ),
  );
  let resizingPreview: { y: number; from: number } | undefined;

  function startResizePreview(e: PointerEvent) {
    resizingPreview = { y: e.clientY, from: previewHeight };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }
  function resizePreview(e: PointerEvent) {
    if (resizingPreview)
      wantedPreviewHeight = resizingPreview.from + e.clientY - resizingPreview.y;
  }
  function endResizePreview() {
    if (!resizingPreview) return;
    resizingPreview = undefined;
    wantedPreviewHeight = previewHeight;
    localStorage.setItem(PREVIEW_HEIGHT_KEY, String(previewHeight));
  }
  function nudgePreview(e: KeyboardEvent) {
    const by = { ArrowUp: -20, ArrowDown: 20 }[e.key];
    if (!by) return;
    e.preventDefault();
    wantedPreviewHeight = previewHeight + by;
    localStorage.setItem(PREVIEW_HEIGHT_KEY, String(previewHeight + by));
  }

  // Timeline view preferences - not persisted to the project document.
  let tool: Tool = $state("select");
  let pxPerFrame = $state(4);
  let snapEnabled = $state(globalThis.localStorage?.getItem(SNAP_KEY) === "on");
  $effect(() => {
    localStorage.setItem(SNAP_KEY, snapEnabled ? "on" : "off");
    localStorage.setItem(UNITS_KEY, rulerUnits);
  });

  const fps = $derived(project ? 1000 / project.step_time_ms : 40);

  let audioEl: HTMLAudioElement | undefined = $state();
  // The `id` of whichever AudioClip audioEl.src currently points at - a
  // plain variable, not reactive state: it's read/written only from
  // `syncAudioToFrame` below, imperatively, never from a `$effect`.
  let loadedAudioClipId: string | undefined;

  // Playback is retried on every frame, so only report a failure once. Pressing
  // play again has another go.
  let audioFailed = false;
  function audioFailure(err: unknown) {
    // Pausing before playback has got going isn't a failure
    if (audioFailed || (err instanceof DOMException && err.name === "AbortError")) return;
    audioFailed = true;
    notify(`Audio playback failed: ${err}`, "error");
  }

  /**
   * Imperatively brings audioEl in line with `frame`: switches clips (with
   * a `loadedmetadata`-gated seek+play), corrects large drift, and starts/
   * stops playback to match `playing`. Called directly from the animation
   * loop on every tick during playback, and from `seek()` for manual
   * scrubs - deliberately *not* a `$effect` reacting to `currentFrame`.
   *
   * Earlier versions split this across two or three separate `$effect`s,
   * each independently re-triggered by Svelte's reactivity whenever
   * `currentFrame` changed - once per animation tick, i.e. constantly
   * during playback. That put two independently-scheduled systems (the
   * rAF loop driving `currentFrame`, and Svelte's effect scheduler
   * reacting to it) in charge of the same mutable `<audio>` element with no
   * shared ordering guarantee, which is exactly what produced the
   * frame-44/45 stuck-loop bug during development. There's no ordering
   * ambiguity to have in the first place if this is just a plain function
   * called from one place at a time.
   */
  function syncAudioToFrame(frame: number) {
    if (!audioEl || !project || audioFailed) return;

    const clip = activeAudioClip(project, frame);
    if (!clip) {
      audioEl.pause();
      return;
    }

    const targetTime =
      clip.source_offset_seconds + ((frame - clip.start_frame) * project.step_time_ms) / 1000;
    // Never ask the element to seek past what it actually reports it can
    // play: `length_frames` is only as accurate as whatever computed it
    // (e.g. a decoded-buffer-length estimate when the clip was added), and
    // can end up longer than the file's real playable duration - a stray
    // MP3 VBR header/encoder padding discrepancy is enough to cause this.
    // Seeking beyond `audioEl.duration` doesn't clamp gracefully in every
    // browser; some snap back to 0 instead, which sounds like the clip
    // randomly restarting rather than ending.
    const clampedTargetTime = Number.isFinite(audioEl.duration)
      ? Math.min(targetTime, audioEl.duration)
      : targetTime;

    if (loadedAudioClipId !== clip.id) {
      loadedAudioClipId = clip.id;
      const el = audioEl;
      el.src = `/api/media/${encodeURIComponent(clip.file)}`;
      // Wait for metadata (duration/seekability) before seeking or playing,
      // rather than doing both immediately after assigning `.src` - seeking
      // and calling play() before the browser has loaded anything
      // (readyState HAVE_NOTHING) is technically permitted by spec but is
      // exactly the kind of ambiguous state that's worth avoiding rather
      // than relying on every engine to queue it correctly.
      el.addEventListener(
        "loadedmetadata",
        () => {
          el.currentTime = Number.isFinite(el.duration)
            ? Math.min(targetTime, el.duration)
            : targetTime;
          if (playing) {
            el.play().catch(audioFailure);
          }
        },
        { once: true },
      );
      return;
    }

    if (!playing || Math.abs(audioEl.currentTime - clampedTargetTime) > 0.75) {
      // Only hard-seek when paused (scrubbing while stopped) or the drift
      // is large enough to be a real desync (e.g. a big timeline jump).
      // During active playback, small drift against the audio element's
      // own real-time clock is left alone rather than fought with a seek
      // on every single frame tick - the two clocks are both ultimately
      // wall-clock-driven and stay close enough without help, and
      // constant seeking is far more audibly disruptive than a few tens
      // of milliseconds of drift.
      audioEl.currentTime = clampedTargetTime;
    }

    if (playing && audioEl.paused) {
      audioEl.play().catch(audioFailure);
    } else if (!playing && !audioEl.paused) {
      audioEl.pause();
    }
  }

  // Independently enforces the loaded clip's end boundary via the audio
  // element's own `timeupdate` event, rather than relying on the rAF-driven
  // animation loop to notice the clip has ended. `timeupdate` is driven by
  // the media pipeline itself and keeps firing even in a backgrounded tab
  // (where rAF is throttled hard enough that the animation loop below may
  // not run for seconds at a time) - without this, a clip playing when the
  // tab loses focus keeps playing past its intended length instead of
  // stopping, since nothing else would notice in time. This is the one
  // piece of audio logic that's a genuine `$effect` rather than part of
  // `syncAudioToFrame`: it only needs to (re)attach when `audioEl` itself
  // changes, not on every frame.
  $effect(() => {
    if (!audioEl) return;
    const el = audioEl;

    const onTimeUpdate = () => {
      if (!project || !loadedAudioClipId) return;
      const loaded = project.audio_clips.find((c) => c.id === loadedAudioClipId);
      if (!loaded) return;

      const intendedEndTime =
        loaded.source_offset_seconds + (loaded.length_frames * project.step_time_ms) / 1000;
      // Whichever comes first: the clip's own intended length, or the
      // file's actual playable duration (see `syncAudioToFrame`'s comment
      // on `clampedTargetTime` for why these can disagree).
      const endTime = Number.isFinite(el.duration)
        ? Math.min(intendedEndTime, el.duration)
        : intendedEndTime;
      if (el.currentTime >= endTime - 0.02) {
        el.pause();
      }
    };

    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  });

  // Posts this window's transport state to any pop-out windows for this
  // project. A plain function called from the same three places
  // `currentFrame`/`playing` ever change (below), rather than a `$effect`
  // reacting to them - same reasoning as `syncAudioToFrame`: this doesn't
  // need to run on every frame tick via Svelte's scheduler when it can just
  // run once, directly, from wherever the state actually changes.
  function syncPopout() {
    channel.post({ playing, frame: currentFrame });
  }

  // Playback follows the clock rather than moving on one frame each time. If
  // the preview can't be drawn fast enough, frames are skipped and it stays in
  // time with the audio.
  let lastTick = 0;
  let unplayedMs = 0;

  const animation = new AnimationFrames(
    () => {
      if (!project) return;
      const now = performance.now();
      unplayedMs += now - lastTick;
      lastTick = now;
      const frames = Math.floor(unplayedMs / project.step_time_ms);
      if (frames === 0) return;
      unplayedMs -= frames * project.step_time_ms;

      const total = totalFrames(project);
      currentFrame = (currentFrame + frames) % total;
      syncAudioToFrame(currentFrame);
      syncPopout();
    },
    { fpsLimit: () => fps, immediate: false },
  );

  const togglePlaying = () => {
    playing = !playing;
    audioFailed = false;
    if (playing) {
      lastTick = performance.now();
      unplayedMs = 0;
      animation.start();
      syncAudioToFrame(currentFrame);
    } else {
      animation.stop();
      audioEl?.pause();
    }
    syncPopout();
  };

  const seek = (frame: number) => {
    currentFrame = frame;
    syncAudioToFrame(frame);
    syncPopout();
  };

  // The pop-out preview, for a second monitor. While it's open, this window doesn't show its
  // own preview, and sends the pop-out the project as it's edited.
  const popout = popoutChannel(page.params.name ?? "");
  /** When the pop-out was last heard from, on this window's clock */
  let popoutHeard: number | undefined = $state();
  let popoutClock = $state(Date.now());
  const poppedOut = $derived(isOpen(popoutHeard, popoutClock));

  popout.listen((message) => {
    if (message.type === "open") {
      const opening = !poppedOut;
      popoutHeard = popoutClock = Date.now();
      // It'd otherwise start at the first frame, until the playhead next moves
      if (opening) syncPopout();
    } else if (message.type === "closed") {
      popoutHeard = undefined;
    }
  });

  onMount(() => {
    // One may still be open from before this window was reloaded
    popout.send({ type: "hello" });
    const ticking = setInterval(() => (popoutClock = Date.now()), HEARTBEAT_MS);
    return () => {
      clearInterval(ticking);
      popout.close();
    };
  });

  $effect(() => {
    if (poppedOut && project)
      popout.send({ type: "project", project: $state.snapshot(project) });
  });

  const popOut = () => {
    const name = popoutWindowName(projectName);
    // Opening it again with its address would reload it, so just find it
    if (poppedOut) window.open("", name)?.focus();
    else window.open(resolve("/editor/[name]/popout", { name: projectName }), name, "popup");
  };

  const bringPreviewBack = () => {
    popout.send({ type: "close" });
    popoutHeard = undefined;
  };

  const scenesByName = $derived(
    Object.fromEntries(scenes.map((s) => [s.name, s])) as Record<string, Scene>,
  );

  const selectedScene = $derived(
    selectedSceneName ? scenesByName[selectedSceneName] : undefined,
  );

  $effect(() => {
    if (sceneRef && selectedScene) {
      sceneRef.restoreCamera(selectedScene);
    }
  });

  // Precomputed once per audio-clip-lane/step-time change (not on every
  // visual clip edit), so the audio-reactive effects (VU bars/beat strobe/
  // spectrum wash) can read it like any other frame-indexed lookup (e.g.
  // `patterns`) instead of decoding/analyzing audio themselves. Each clip's
  // own trimmed window is analyzed independently and spliced into its span
  // of the result, leaving gaps between clips at a neutral zero. See
  // `#lib/audioEnvelope.ts`'s `loadProjectAudioEnvelope`.
  let audioEnvelope: AudioEnvelope = $state(emptyAudioEnvelope(1));

  $effect(() => {
    const stepTimeMs = project?.step_time_ms;
    const frameCount = project ? untrack(() => totalFrames(project!)) : 1;

    // Read every field that should invalidate the envelope synchronously,
    // so the effect actually re-runs on a trim/move/file-swap - the
    // subsequent decode/analysis happens in a promise, outside reactive
    // tracking, so anything only touched there wouldn't otherwise register.
    const clipsSignature = project?.audio_clips
      .map(
        (c) =>
          `${c.id}:${c.file}:${c.start_frame}:${c.length_frames}:${c.source_offset_seconds}`,
      )
      .join("|");

    if (!project || !stepTimeMs || !clipsSignature) {
      audioEnvelope = emptyAudioEnvelope(frameCount);
      return;
    }

    loadProjectAudioEnvelope(project.audio_clips, stepTimeMs, frameCount)
      .then((env) => {
        audioEnvelope = env;
      })
      .catch((err) => {
        notify(`Failed to analyze audio: ${err}`, "error");
        audioEnvelope = emptyAudioEnvelope(frameCount);
      });
  });

  onMount(async () => {
    await Promise.all([
      loadProject(),
      loadLayout().then((l) => {
        layout = l;
      }),
      loadMeshes(),
      loadScenes(),
      loadMedia(),
    ]);
  });

  const loadProject = async () => {
    const { data, error } = await getProject({ path: { name: projectName } });
    if (data) {
      project = normalizeProject(data);
      history = new SnapshotHistory($state.snapshot(project) as SequenceProject);
      // A pop-out window opened after this point would otherwise sit at
      // the channel's default {playing: false, frame: 0} until this
      // window's transport state next changes.
      syncPopout();
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadMeshes = async () => {
    const { data, error } = await listMeshes();
    if (data) {
      meshes = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadScenes = async () => {
    const { data, error } = await listScenes();
    if (data) {
      scenes = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  const loadMedia = async () => {
    const { data, error } = await listMedia();
    if (data) {
      mediaFiles = data;
    }
    if (error) {
      notify(`${error.error}`, "error");
    }
  };

  let saving = $state(false);

  const save = async () => {
    if (!project || !history || saving) return;

    // What's saved is what's been recorded, so it's marked as saved afterwards
    const body = $state.snapshot(project) as SequenceProject;
    history.record(body);
    const checkpoint = history.checkpoint();
    // The duration saved covers every clip, as it's what the list of projects shows. It's
    // only a floor for `totalFrames()` while editing, so it isn't changed here.
    body.duration_frames = totalFrames(body);

    saving = true;
    const { error } = await saveProject({
      path: { name: projectName },
      body: body as unknown as Record<string, unknown>,
    });
    saving = false;

    if (error) {
      notify(`${error.error}`, "error");
    } else {
      history.markSaved(checkpoint);
      notify("Project saved", "success");
    }
  };

  let baking = $state(false);
  let bakeProgress = $state(0);

  /** Bakes the project, then either goes to the sequences, or plays it on the lights and
   * stays, so it can be changed and tried again */
  const bake = async (play = false) => {
    if (!project || !index) return;

    baking = true;
    bakeProgress = 0;
    const filename = `${project.name}.fseq`;
    const baked = await bakeProject(project, index, scenesByName, filename, (done) => {
      bakeProgress = done;
    });
    baking = false;
    const { error, playlist, chapters } = baked;

    // With chapters, the sequence plays as a whole, for trying it out
    if (error) {
      notify(`${error}`, "error");
    } else if (play) {
      const played = await runSequence({ path: { sequence: filename } });
      if (played.error) notify(`Baked, but couldn't play: ${played.error.error}`, "error");
      else notify(`Baked, and playing on the lights`, "success");
      await updateStatus();
    } else {
      if (playlist) {
        const n = `${chapters} chapter${chapters === 1 ? "" : "s"}`;
        notify(
          chapters > 0
            ? `Baked as ${filename}, and ${n} in the playlist ${playlist}`
            : `Baked as ${filename}, which the playlist ${playlist} plays, as there are no markers`,
          "success",
        );
        await goto(resolve("/playlists"));
      } else {
        notify(`Baked as ${filename}`, "success");
        await goto(resolve("/sequences"));
      }
    }
  };

  // Groups are edited on the layout page, in another tab, so pick up changes from there
  async function reloadLayout() {
    if (document.visibilityState !== "visible" || !layout) return;
    const latest = await loadLayout();
    if (latest && latest.revision !== layout.revision) layout = latest;
  }

  let clipModalTarget: ClipModalTarget | undefined = $state();

  let selectedIds: string[] = $state([]);
  // Where pasted clips go
  let activeLayerId: string | undefined = $state();
  let clipBoard: ClipBoard | undefined = $state.raw();
  onMount(() => (clipBoard = loadClipBoard()));

  // Where pasted phrases go
  let activeTrackId: string | undefined = $state();
  let timeline: ReturnType<typeof Timeline> | undefined = $state();

  const isClip = (id: string) =>
    !!project?.layers.some((l) => l.clips.some((c) => c.id === id));
  const isPhrase = (id: string) =>
    !!project?.lyrics.some((t) => t.phrases.some((p) => p.id === id));
  // The selected clips and phrases that are still there, as undo can take them away
  const selection = $derived(
    project ? selectedIds.filter((id) => isClip(id) || isPhrase(id)) : [],
  );

  function selectClip(layerId: string, clip: Clip, add: boolean) {
    activeLayerId = layerId;
    if (!add) selectedIds = [clip.id];
    else if (selection.includes(clip.id))
      selectedIds = selection.filter((id) => id !== clip.id);
    else selectedIds = [...selection, clip.id];
  }

  function selectPhrase(trackId: string, id: string, add: boolean) {
    activeTrackId = trackId;
    if (!add) selectedIds = [id];
    else if (selection.includes(id)) selectedIds = selection.filter((s) => s !== id);
    else selectedIds = [...selection, id];
  }

  function pickTrack(trackId: string) {
    activeTrackId = trackId;
    selectedIds = [];
  }

  function pickLayer(layerId: string) {
    activeLayerId = layerId;
    selectedIds = [];
  }

  /** Records a change as a step of its own, however soon after the last it comes */
  function commit() {
    if (project && history) history.record($state.snapshot(project) as SequenceProject);
  }

  const plainProject = () => $state.snapshot(project) as SequenceProject;

  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  /** "2 clips", "1 phrase", or "2 clips and 1 phrase" */
  function describeItems(clips: number, phrases: number) {
    const parts = [clips && count(clips, "clip"), phrases && count(phrases, "phrase")];
    return parts.filter(Boolean).join(" and ");
  }
  const selectionText = $derived(
    describeItems(selection.filter(isClip).length, selection.filter(isPhrase).length),
  );

  function copySelection() {
    // Copied from a snapshot, as a `$state` can't be cloned
    const board = project && copyClips(plainProject(), selection);
    if (!board) return;
    saveClipBoard(board);
    clipBoard = board;
    notify(`Copied ${describeItems(board.clips.length, board.phrases?.length ?? 0)}`, "info");
  }

  /** Adds the clips and phrases, with any spellings the phrases' words came with */
  function place(result: Pasted | { error: string }, spellings?: Record<string, string>) {
    if (!project) return;
    if ("error" in result) {
      notify(result.error, "warning");
      return;
    }
    selectedIds = [
      ...addClips(project, result.placement),
      ...addPhrases(project, result.phrases, spellings),
    ];
    commit();
  }

  /** At the playhead, with the top clip on the picked layer and phrase on the picked track */
  function paste() {
    if (!project || !clipBoard) return;
    const layer = project.layers.findIndex((l) => l.id === activeLayerId);
    const track = project.lyrics.findIndex((t) => t.id === activeTrackId);
    place(
      placeBoard(project, clipBoard, {
        layer: Math.max(0, layer),
        track: Math.max(0, track),
        frame: currentFrame,
      }),
      clipBoard.spellings,
    );
  }

  function duplicateSelection() {
    if (project) place(duplicateClips(plainProject(), selection));
  }

  /** Starts or ends each selected clip at the playhead, and says about any that can't */
  function alignSelection(edge: Edge) {
    if (!project || selection.length === 0) return;
    const result = alignToFrame(
      project.layers,
      selection,
      currentFrame,
      edge,
      project.step_time_ms,
    );
    if (result.moved > 0) commit();
    if (result.tooShort || result.blocked) notify(describeAligned(result, edge), "warning");
  }

  function deleteSelection() {
    if (!project) return;
    removeClips(project, selection);
    removePhrases(project, selection);
    selectedIds = [];
    commit();
  }

  function openSelection() {
    if (isPhrase(selection[0])) {
      timeline?.openPhrase(selection[0]);
      return;
    }
    const layer = project?.layers.find((l) => l.clips.some((c) => c.id === selection[0]));
    const clip = layer?.clips.find((c) => c.id === selection[0]);
    if (layer && clip) requestEditClip(layer.id, clip);
  }

  const clipModalLayer = $derived(
    project?.layers.find((l) => l.id === clipModalTarget?.layerId),
  );

  function requestAddClip(layerId: string) {
    clipModalTarget = { layerId, clip: undefined };
  }

  function requestEditClip(layerId: string, clip: Clip) {
    clipModalTarget = { layerId, clip };
  }

  function saveClip(clipData: Omit<Clip, "id">) {
    if (!project || !clipModalTarget) return;

    const layer = project.layers.find((l) => l.id === clipModalTarget?.layerId);
    if (!layer) return;

    const existingId = clipModalTarget.clip?.id;
    if (existingId) {
      const existing = layer.clips.find((c) => c.id === existingId);
      if (existing) {
        Object.assign(existing, clipData);
      }
    } else {
      const id = newId();
      layer.clips.push({ id, ...clipData });
      selectedIds = [id];
      activeLayerId = layer.id;
    }

    clipModalTarget = undefined;
    commit();
  }

  function deleteClip() {
    if (!project || !clipModalTarget?.clip) return;

    const layer = project.layers.find((l) => l.id === clipModalTarget?.layerId);
    if (!layer) return;

    const clipId = clipModalTarget.clip.id;
    layer.clips = layer.clips.filter((c) => c.id !== clipId);

    clipModalTarget = undefined;
    commit();
  }

  $effect(() => {
    if (project && index) loadProjectPatterns(project, index);
  });

  $effect(() => {
    if (project && index) loadImportedFrames(project, index);
  });

  $effect(() => {
    if (project) loadProjectPictures(project);
  });

  // Chapters whose last frame doesn't look like their first, which would jump if they
  // repeat. Every chapter's checked, so changing one to repeat warns straight away.
  const loopJumps = $derived.by(() => {
    void $importedFrames;
    void $picturesLoaded;
    if (!project || !index) return [];
    const at = (frame: number) =>
      composite(project!, index!, scenesByName, $patterns, frame, audioEnvelope);
    return chapters(project)
      .filter((c) => c.markerId && c.end - c.start > 1)
      .filter((c) => frameDifference(at(c.start), at(c.end - 1)) > LOOP_JUMP)
      .map((c) => c.markerId!);
  });

  let colors = $derived.by(() => {
    // Imported frames arrive a few at a time
    void $importedFrames;
    void $picturesLoaded;
    return project && index
      ? composite(project, index, scenesByName, $patterns, currentFrame, audioEnvelope)
      : [];
  });
</script>

<!-- Clips copied in another tab can be pasted here -->
<svelte:window
  {onkeydown}
  bind:innerHeight
  bind:innerWidth
  onstorage={() => (clipBoard = loadClipBoard())} />

<svelte:document onvisibilitychange={reloadLayout} />

<svelte:head>
  <title>LEDPlayr: Sequence Editor - {projectName}</title>
</svelte:head>

<!-- On a big enough screen the editor fills the window, and only the timeline scrolls -->
<div class="flex grow flex-col gap-3 p-5 lg:h-dvh lg:overflow-hidden">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div class="flex min-w-0 items-center gap-2">
      <a
        href={resolve("/editor")}
        class="text-base-content/60 hover:text-primary flex shrink-0 items-center gap-1 text-sm">
        <PhArrowLeft />
        Sequence Editor
      </a>
      <span class="opacity-50">/</span>
      <h1 class="truncate text-xl font-semibold">{projectName}</h1>
      {#if history?.dirty}
        <span class="badge badge-warning badge-sm shrink-0">Not saved</span>
      {/if}
    </div>

    {#if project && index}
      <!-- The project bar: playing it, and what's done with the whole project -->
      <div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Project">
        <button
          class="btn btn-sm"
          onclick={togglePlaying}
          aria-label={playing ? "Pause" : "Play"}
          title="Space">
          {#if playing}
            <PhPauseDuotone />
            Pause
          {:else}
            <PhPlayDuotone />
            Play
          {/if}
        </button>
        <span class="text-base-content/60 text-sm tabular-nums">
          Frame {currentFrame} · {formatTime(currentFrame, project.step_time_ms)}
        </span>
        <label class="select select-sm w-auto shrink-0">
          <span class="label">Frame rate</span>
          <select
            value={project.step_time_ms}
            onchange={(e) => setFrameRate(Number(e.currentTarget.value))}>
            {#each FRAME_RATES as rate (rate.stepTimeMs)}
              <option value={rate.stepTimeMs}>{rate.label}</option>
            {/each}
            {#if !usualRate}
              <option value={project.step_time_ms}>
                {Math.round(100000 / project.step_time_ms) / 100} fps
              </option>
            {/if}
          </select>
        </label>
        <button class="btn btn-primary btn-sm" disabled={saving} onclick={save} title="Ctrl+S">
          <PhFloppyDiskDuotone />
          Save
        </button>
        <button class="btn btn-secondary btn-sm" disabled={baking} onclick={() => bake()}>
          <PhFireDuotone />
          {baking ? `Baking ${Math.round(bakeProgress * 100)}%` : "Bake"}
        </button>
        <button
          class="btn btn-sm"
          disabled={baking}
          onclick={() => bake(true)}
          title="Bake, then play it once on the real lights">
          <PhLightbulbFilamentDuotone />
          Bake and play
        </button>
        <button class="btn btn-sm" onclick={popOut}>
          <PhArrowSquareOutDuotone />
          Pop out
        </button>
        <a
          class="btn btn-sm"
          href={resolve("/layout")}
          target="_blank"
          title="Opens the layout in another tab. Changes appear here when you come back.">
          <PhUsersThreeDuotone />
          Edit Groups
        </a>
      </div>
    {/if}
  </div>

  {#if project && index}
    <ClipModal
      target={clipModalTarget}
      layer={clipModalLayer}
      {index}
      {scenes}
      {currentFrame}
      stepTimeMs={project.step_time_ms}
      projectName={project.name}
      lyrics={project.lyrics}
      onSave={saveClip}
      onDelete={deleteClip}
      onClose={() => {
        clipModalTarget = undefined;
      }} />

    <!-- `src`/`currentTime` are owned imperatively by the audio-sync effect
         above (it needs to decide whether swapping clips warrants a reload),
         so this element deliberately has no reactive `src` attribute. -->
    <audio bind:this={audioEl}></audio>

    <Panel title="Preview" class="shrink-0">
      {#snippet headerRight()}
        {#if !poppedOut}
          <label class="select select-sm">
            <span class="label">Camera</span>
            <select bind:value={selectedSceneName}>
              <option value="">Default view</option>
              {#each scenes as s (s.name)}
                <option value={s.name}>{s.name}</option>
              {/each}
            </select>
          </label>
        {/if}
      {/snippet}
      {#if poppedOut}
        <div
          class="flex flex-wrap items-center justify-between gap-2 text-sm"
          data-testid="preview-popped-out">
          <span class="opacity-70">The preview is in its own window.</span>
          <div class="flex gap-2">
            <button class="btn btn-sm" onclick={popOut}>
              <PhArrowSquareOutDuotone /> Show it
            </button>
            <button class="btn btn-sm" onclick={bringPreviewBack}>
              <PhArrowSquareInDuotone /> Bring it back
            </button>
          </div>
        </div>
      {:else}
        <div
          class="w-full overflow-hidden rounded-lg bg-neutral-900 max-lg:h-[45vh] max-lg:min-h-60"
          style:height={isLarge ? `${previewHeight}px` : undefined}
          data-testid="preview">
          <Canvas>
            <VirtualDisplay {index} {colors} {meshes} bind:this={sceneRef} />
          </Canvas>
        </div>
      {/if}
    </Panel>

    {#if !poppedOut}
      <!-- Dragged to share the window between the preview and the timeline -->
      <!-- A focusable separator can be moved, though Svelte counts it as static -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="group -my-2 flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center max-lg:hidden"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Preview size"
        aria-valuenow={previewHeight}
        aria-valuemin={MIN_PREVIEW_PX}
        tabindex="0"
        onpointerdown={startResizePreview}
        onpointermove={resizePreview}
        onpointerup={endResizePreview}
        onpointercancel={endResizePreview}
        onkeydown={nudgePreview}>
        <div
          class="bg-base-content/20 group-hover:bg-primary group-focus-visible:bg-primary h-1 w-16 rounded-full">
        </div>
      </div>
    {/if}

    {#snippet timelineTools()}
      <!-- The timeline bar: changing what's on it, and how it's shown. Icons, each named
           when pointed at, so it fits on one line and the lanes don't jump as the selection
           changes. Above the lanes, so its tooltips are. -->
      <div
        class="relative z-50 flex min-w-0 grow items-center justify-end gap-1 max-lg:flex-wrap"
        role="toolbar"
        aria-label="Timeline">
        {#if selection.length > 0}
          <span class="text-base-content/60 mr-1 truncate text-xs">
            {selectionText} selected
          </span>
          {#if selection.length === 1}
            <div class="join">
              <ToolButton
                icon={PhNotePencilDuotone}
                label="Edit"
                keys="Enter, or double-click"
                onclick={openSelection} />
            </div>
          {/if}
          <div class="join">
            <ToolButton
              icon={PhAlignLeftSimpleDuotone}
              label="Start here"
              keys="["
              hint="Starts the selected clips at the playhead"
              onclick={() => alignSelection("start")} />
            <ToolButton
              icon={PhAlignRightSimpleDuotone}
              label="End here"
              keys="]"
              hint="Ends the selected clips at the playhead"
              onclick={() => alignSelection("end")} />
          </div>
          <div class="join">
            <ToolButton
              icon={PhStackPlusDuotone}
              label="Duplicate"
              keys="Ctrl+D"
              onclick={duplicateSelection} />
            <ToolButton
              icon={PhTrashDuotone}
              label="Delete"
              keys="Delete"
              onclick={deleteSelection} />
          </div>
        {/if}
        <div class="join">
          {#if selection.length > 0}
            <ToolButton
              icon={PhCopyDuotone}
              label="Copy"
              keys="Ctrl+C"
              onclick={copySelection} />
          {/if}
          <ToolButton
            icon={PhClipboardTextDuotone}
            label="Paste"
            keys="Ctrl+V"
            hint="At the playhead, on the layer picked"
            disabled={!clipBoard}
            onclick={paste} />
        </div>
        <div class="join ml-2">
          <ToolButton
            icon={PhArrowArcLeftDuotone}
            label="Undo"
            keys="Ctrl+Z"
            disabled={!history?.canUndo}
            onclick={undo} />
          <ToolButton
            icon={PhArrowArcRightDuotone}
            label="Redo"
            keys="Ctrl+Shift+Z"
            disabled={!history?.canRedo}
            onclick={redo} />
        </div>
        <div class="join ml-2" role="group" aria-label="Tool">
          <ToolButton
            icon={PhCursorDuotone}
            label="Select"
            keys="V"
            hint="Drag on an empty part of the lanes to select the clips in a box"
            pressed={tool === "select"}
            onclick={() => (tool = "select")} />
          <ToolButton
            icon={PhHandDuotone}
            label="Pan"
            keys="H"
            hint="Drag to move about the timeline. The middle button does too, with either."
            pressed={tool === "pan"}
            onclick={() => (tool = "pan")} />
        </div>
        <div class="join ml-2">
          <ToolButton
            icon={PhMagnetDuotone}
            label="Snap"
            hint="Clips snap to the ruler's marks"
            pressed={snapEnabled}
            onclick={() => (snapEnabled = !snapEnabled)} />
          <ToolButton
            icon={PhTimerDuotone}
            label="Seconds"
            hint="Count the ruler, and snap clips, in seconds rather than frames"
            pressed={rulerUnits === "seconds"}
            onclick={() => (rulerUnits = rulerUnits === "seconds" ? "frames" : "seconds")} />
        </div>
        <div class="tooltip tooltip-bottom ml-2 flex items-center gap-1" data-tip="Zoom">
          <PhMagnifyingGlassDuotone class="size-[18px] opacity-70" aria-hidden="true" />
          <input
            type="range"
            min="1"
            max="20"
            bind:value={pxPerFrame}
            aria-label="Zoom"
            class="range range-xs w-24" />
        </div>
      </div>
    {/snippet}
    <Panel
      title="Timeline"
      headerRight={timelineTools}
      class="flex flex-col max-lg:h-[75dvh] lg:min-h-0 lg:grow"
      bodyClass="min-h-0 grow">
      <Timeline
        bind:project
        bind:busy={timelineBusy}
        {loopJumps}
        layout={index.layout}
        {mediaFiles}
        {currentFrame}
        {pxPerFrame}
        snap={snapEnabled}
        units={rulerUnits}
        onSeek={seek}
        onRequestAddClip={requestAddClip}
        onSelectClip={selectClip}
        onOpenClip={requestEditClip}
        onPickLayer={pickLayer}
        onPlaced={(ids) => (selectedIds = ids)}
        onSelect={(ids) => (selectedIds = ids)}
        onSelectPhrase={selectPhrase}
        onPickTrack={pickTrack}
        {activeTrackId}
        bind:this={timeline}
        {tool}
        selectedIds={selection}
        {activeLayerId} />
    </Panel>
  {:else}
    <p class="text-gray-500">Loading project...</p>
  {/if}
</div>
