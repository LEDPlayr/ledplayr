/**
 * The sequence editor's transport: playing, the playhead, and the audio kept in time
 * with it.
 */
import type { SequenceProject } from "#lib/sequenceProject.js";

import { activeAudioClip, totalFrames } from "#lib/sequenceProject.js";
import { notify } from "#lib/utils.js";

/** Drift this big while playing is a real jump, so the audio's moved to match */
export const MAX_DRIFT_S = 0.75;

export class Transport {
  playing = $state(false);
  currentFrame = $state(0);
  /** The page's `<audio>`, whose `src` and `currentTime` only this sets */
  audio: HTMLAudioElement | undefined = $state();

  /** The audio clip `audio` has loaded */
  #loadedClipId: string | undefined;
  /** Playback is retried on every frame, so a failure is only reported once. Pressing
   * play again has another go. */
  #audioFailed = false;
  #lastTick = 0;
  #unplayedMs = 0;
  #frameRequest: number | undefined;

  /**
   * @param project The project played
   * @param onMove Called whenever the playhead moves or playing starts or stops, for the
   *   pop-out
   */
  constructor(
    private project: () => SequenceProject | undefined,
    private onMove: () => void = () => {},
  ) {}

  togglePlaying = () => {
    this.playing = !this.playing;
    this.#audioFailed = false;
    if (this.playing) {
      this.#lastTick = performance.now();
      this.#unplayedMs = 0;
      this.#frameRequest = requestAnimationFrame(this.#tick);
      this.syncAudio(this.currentFrame);
    } else {
      this.#stopTicking();
      this.audio?.pause();
    }
    this.onMove();
  };

  seek = (frame: number) => {
    this.currentFrame = frame;
    this.syncAudio(frame);
    this.onMove();
  };

  /** Stops playing, as the page closes */
  destroy() {
    this.#stopTicking();
    this.audio?.pause();
  }

  #stopTicking() {
    if (this.#frameRequest !== undefined) cancelAnimationFrame(this.#frameRequest);
    this.#frameRequest = undefined;
  }

  // Playback follows the clock rather than moving on one frame each time. If the preview
  // can't be drawn fast enough, frames are skipped and it stays in time with the audio.
  #tick = () => {
    this.#frameRequest = requestAnimationFrame(this.#tick);
    const project = this.project();
    if (!project) return;
    const now = performance.now();
    this.#unplayedMs += now - this.#lastTick;
    this.#lastTick = now;
    const frames = Math.floor(this.#unplayedMs / project.step_time_ms);
    if (frames === 0) return;
    this.#unplayedMs -= frames * project.step_time_ms;
    this.currentFrame = (this.currentFrame + frames) % totalFrames(project);
    this.syncAudio(this.currentFrame);
    this.onMove();
  };

  #audioFailure = (err: unknown) => {
    // Pausing before playback has got going isn't a failure
    if (this.#audioFailed || (err instanceof DOMException && err.name === "AbortError")) return;
    this.#audioFailed = true;
    notify(`Audio playback failed: ${err}`, "error");
  };

  /**
   * Brings the audio in line with `frame`: switches clips, corrects large drift, and
   * starts or stops it to match `playing`. Called from the tick and from `seek`, rather
   * than an effect on `currentFrame`, so only one thing at a time ever changes the
   * `<audio>`. Two effects that each reacted to the playhead once got it stuck looping.
   */
  syncAudio(frame: number) {
    const el = this.audio;
    const project = this.project();
    if (!el || !project || this.#audioFailed) return;

    const clip = activeAudioClip(project, frame);
    if (!clip) {
      el.pause();
      return;
    }

    const target =
      clip.source_offset_seconds + ((frame - clip.start_frame) * project.step_time_ms) / 1000;
    // A clip's length can be a little longer than its file plays for, as an MP3's
    // padding can make it. Some browsers go back to the start when asked to go past the
    // end, which sounds like the clip restarting.
    const within = (el: HTMLAudioElement) =>
      Number.isFinite(el.duration) ? Math.min(target, el.duration) : target;

    if (this.#loadedClipId !== clip.id) {
      this.#loadedClipId = clip.id;
      el.src = `/api/media/${encodeURIComponent(clip.file)}`;
      // Not seeking or playing until the browser knows how long it is
      el.addEventListener(
        "loadedmetadata",
        () => {
          el.currentTime = within(el);
          if (this.playing) el.play().catch(this.#audioFailure);
        },
        { once: true },
      );
      return;
    }

    // Small drift while playing is left alone, as seeking on every frame is far worse
    // to hear than a few milliseconds out
    if (!this.playing || Math.abs(el.currentTime - within(el)) > MAX_DRIFT_S) {
      el.currentTime = within(el);
    }
    if (this.playing && el.paused) el.play().catch(this.#audioFailure);
    else if (!this.playing && !el.paused) el.pause();
  }

  /**
   * Stops the audio at the end of its clip. The tick would, but it barely runs in a tab
   * that's in the background, and the audio's own `timeupdate` still fires there.
   */
  watchEnds(el: HTMLAudioElement): () => void {
    const onTimeUpdate = () => {
      const project = this.project();
      const loaded = project?.audio_clips.find((c) => c.id === this.#loadedClipId);
      if (!project || !loaded) return;
      const intendedEnd =
        loaded.source_offset_seconds + (loaded.length_frames * project.step_time_ms) / 1000;
      const end = Number.isFinite(el.duration)
        ? Math.min(intendedEnd, el.duration)
        : intendedEnd;
      if (el.currentTime >= end - 0.02) el.pause();
    };
    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  }
}
