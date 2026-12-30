/** Doing slow things without the program that asked giving up on them */

/** Less than the minute that many programs wait for an answer */
const WAIT_MS = 45_000;

export interface StillWorking {
  still_working: string;
}

const jobs = new Map<string, { started: number; work: Promise<unknown> }>();

/**
 * Starts some work, or carries on waiting for it if it's been started. If it takes too
 * long it goes on by itself, and asking for the same again gets its result.
 */
export async function patiently<T>(
  key: string,
  start: () => Promise<T>,
  waitMs = WAIT_MS,
): Promise<T | StillWorking> {
  let job = jobs.get(key);
  if (!job) {
    job = { started: Date.now(), work: start() };
    // Failing between two calls isn't a crash: the next is told
    job.work.catch(() => {});
    jobs.set(key, job);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = Symbol();
  const waited = new Promise<typeof late>((resolve) => {
    timer = setTimeout(() => resolve(late), waitMs);
  });
  try {
    const result = await Promise.race([job.work, waited]);
    if (result !== late) {
      jobs.delete(key);
      return result as T;
    }
  } catch (e) {
    jobs.delete(key);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const seconds = Math.round((Date.now() - job.started) / 1000);
  return {
    still_working: `It's been going for ${seconds} seconds. Call this again with the same arguments to carry on waiting.`,
  };
}

let last: Promise<unknown> = Promise.resolve();

/** Runs one at a time, so two changes asked for at once don't undo each other */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}
