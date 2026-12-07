import type { Color, SystemInfo } from "./client";
import type { Notification, PlayerStatus } from "./types";

import { writable } from "svelte/store";

export const sysInfo = writable<SystemInfo | undefined>(undefined);
export const playerStatus = writable<PlayerStatus>("unknown");
export const notifications = writable<Notification>(undefined);

export const darkMode = writable<boolean | null>(
  JSON.parse(localStorage.getItem("darkMode") || "null"),
);

export const patterns = writable<Record<string, Color[]>>({});

/** Transport state shared between a sequence-editor window and its pop-outs. */
export interface PreviewTransportState {
  playing: boolean;
  frame: number;
}

/**
 * Creates a `BroadcastChannel`-backed store for a sequence-editor project's
 * playback transport (play/pause + current frame), so a main editor window
 * and any pop-out viewer windows for the same project stay in sync without
 * either one owning the "real" state. Every tab/window that calls this for
 * the same `projectName` shares updates: calling `post()` broadcasts to
 * every other subscriber (including other windows) and updates this
 * instance's own store immediately.
 */
export function createPreviewChannel(projectName: string) {
  const channel = new BroadcastChannel(`ledplayr-preview-${projectName}`);
  const store = writable<PreviewTransportState>({ playing: false, frame: 0 });

  channel.onmessage = (event: MessageEvent<PreviewTransportState>) => {
    store.set(event.data);
  };

  function post(state: PreviewTransportState) {
    store.set(state);
    channel.postMessage(state);
  }

  function close() {
    channel.close();
  }

  return { subscribe: store.subscribe, post, close };
}
