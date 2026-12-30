/**
 * Stand-ins for the few parts of a browser that the web app's drawing and baking use, so
 * they run in Node as they are. Pictures aren't covered: they'd need a canvas.
 */
import { decodeSound, resample, Sound } from "./audio.js";

class Decoder {
  async decodeAudioData(data: ArrayBuffer) {
    return decodeSound(new Uint8Array(data));
  }
  async close() {}
}

/** Mixes mono sounds together, each starting at its time */
class Mixer {
  readonly destination = {};
  #out: Float32Array;
  #rate: number;

  constructor(_channels: number, length: number, sampleRate: number) {
    this.#out = new Float32Array(length);
    this.#rate = sampleRate;
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    return new Sound(
      Array.from({ length: channels }, () => new Float32Array(length)),
      sampleRate,
    );
  }

  createBufferSource() {
    const source = {
      buffer: undefined as Sound | undefined,
      connect: () => {},
      start: (when: number, offset: number, duration: number) => {
        const { buffer } = source;
        if (!buffer) return;
        const from = Math.round(offset * buffer.sampleRate);
        const part = buffer.channels[0].subarray(
          from,
          from + Math.round(duration * buffer.sampleRate),
        );
        const first = Math.round(when * this.#rate);
        resample(part, buffer.sampleRate, this.#rate).forEach((v, i) => {
          if (first + i < this.#out.length) this.#out[first + i] += v;
        });
      },
    };
    return source;
  }

  async startRendering() {
    return new Sound([this.#out], this.#rate);
  }
}

/** Sets the stand-ins up, with addresses such as `/api/media` read from `server` */
export function actAsBrowser(server: string) {
  const nodeFetch = globalThis.fetch;
  Object.assign(globalThis, {
    fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      nodeFetch(
        typeof input === "string" && input.startsWith("/") ? server + input : input,
        init,
      ),
    AudioContext: Decoder,
    OfflineAudioContext: Mixer,
  });
  // What's printed is read as messages by the program this is talking to
  console.log = console.error;
}

/** An address as it's typed on the Sync page: `ledplayr.local`, without `http` or a port */
export function serverAddress(typed: string): string {
  const url = new URL(/^https?:\/\//.test(typed) ? typed : `http://${typed}`);
  if (!url.port && url.protocol === "http:") url.port = "3000";
  return url.origin;
}
