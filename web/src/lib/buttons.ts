/**
 * Buttons on the Buttons page: what each kind of press does, and how long since a button
 * was heard from. The protocol buttons speak is in docs/internals/ButtonProtocol.md.
 */
import type { Action, Button, ButtonSettings, PressKind } from "#lib/client/index.js";

export const PROTOCOL_URL =
  "https://github.com/LEDPlayr/ledplayr/blob/main/docs/internals/ButtonProtocol.md";

export const PRESS_KINDS: { kind: PressKind; label: string }[] = [
  { kind: "short", label: "Press" },
  { kind: "double", label: "Double press" },
  { kind: "long", label: "Long press" },
];

/** Buttons should report at least every 5 minutes, so one quiet for 15 is marked */
const QUIET_AFTER_S = 15 * 60;

/**
 * What a kind of press does, as one choice: `""` for nothing, `schedule`, `stop`, or
 * `playlist:<name>` or `sequence:<name>`
 */
export function choiceOf(button: ButtonSettings, kind: PressKind): string {
  const action = button[`${kind}_action`];
  const target = button[`${kind}_target`];
  if (action === "playlist" || action === "sequence") return `${action}:${target}`;
  return action === "no_action" ? "" : action;
}

/** Sets what a kind of press does from a choice made by `choiceOf` */
export function choose(button: ButtonSettings, kind: PressKind, choice: string) {
  const [action, ...rest] = choice.split(":");
  const known: Action[] = ["schedule", "stop", "playlist", "sequence"];
  button[`${kind}_action`] = known.includes(action as Action)
    ? (action as Action)
    : "no_action";
  button[`${kind}_target`] = rest.join(":");
}

/** What a kind of press does, in words */
export function describe(button: ButtonSettings, kind: PressKind): string {
  const target = button[`${kind}_target`];
  switch (button[`${kind}_action`]) {
    case "playlist":
      return `Plays ${target}`;
    case "sequence":
      return `Plays ${target}`;
    case "schedule":
      return "Back to the schedule";
    case "stop":
      return "Stops";
    default:
      return "Nothing";
  }
}

/** How long ago a time was, in words, from Unix seconds */
export function ago(then: number | null | undefined, now: number): string {
  if (then === null || then === undefined) return "Never";
  const s = Math.max(0, Math.round(now - then));
  if (s < 60) return "Just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hr ago`;
  return `${Math.floor(h / 24)} days ago`;
}

/** Whether a button hasn't been heard from for a while, or ever */
export function quiet(button: Button, now: number): boolean {
  return (
    button.last_heard === null ||
    button.last_heard === undefined ||
    now - button.last_heard > QUIET_AFTER_S
  );
}

/** A new button's settings: heard through `receiver`, or HTTP, and doing nothing */
export function newSettings(receiver: string | null): ButtonSettings {
  return {
    name: "",
    receiver,
    short_action: "no_action",
    short_target: "",
    double_action: "no_action",
    double_target: "",
    long_action: "no_action",
    long_target: "",
  };
}

/** Just a button's settings, to save */
export function settingsOf(button: ButtonSettings): ButtonSettings {
  const { name, receiver, ...actions } = button;
  const kinds = PRESS_KINDS.map(({ kind }) => kind);
  const picked = Object.fromEntries(
    kinds.flatMap((k) => [
      [`${k}_action`, actions[`${k}_action`]],
      [`${k}_target`, actions[`${k}_target`]],
    ]),
  );
  return { name, receiver: receiver ?? null, ...picked } as ButtonSettings;
}
