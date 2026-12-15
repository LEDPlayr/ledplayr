// The style guide's rules for buttons and wording (docs/internals/StyleGuide.md). The
// /styleguide page shows them, and styleguide.test.ts checks the web app follows them.

/** Buttons that sit beside a full-size input and so are full size too, to line up with
 * it. Buttons joined to an input with `join-item` don't need listing. */
export const BESIDE_AN_INPUT: { file: string; label: string }[] = [
  { file: "routes/config/+page.svelte", label: "Refresh the audio outputs" },
  { file: "routes/sync/+page.svelte", label: "Compare" },
  { file: "routes/buttons/+page.svelte", label: "Try a" },
];

/** Full-size buttons that aren't beside an input. */
export const FULL_SIZE: { file: string; why: string }[] = [
  { file: "lib/components/Navbar.svelte", why: "The phone menu button, sized for a thumb" },
];

/** The app's name, always written this way. */
export const NAME = "LEDPlayr";

/** American spellings, and the British ones to use instead. */
export const BRITISH: Record<string, string> = {
  color: "colour",
  colors: "colours",
  center: "centre",
  centered: "centred",
  gray: "grey",
  canceled: "cancelled",
  canceling: "cancelling",
  behavior: "behaviour",
  favorite: "favourite",
  favorites: "favourites",
  initialize: "initialise",
  organize: "organise",
  recognize: "recognise",
  normalize: "normalise",
};

/** Characters that stand in for an icon. Use a Phosphor icon instead. */
export const ICON_CHARACTERS = [
  "×",
  "&times;",
  "✕",
  "✖",
  "✓",
  "✔",
  "▶",
  "◀",
  "←",
  "→",
  "↑",
  "↓",
];

/** Words that keep their capitals in sentence case. Words in capitals, like API, do
 * anyway. */
export const PROPER_NOUNS = ["LEDPlayr", "GitHub", "Bluetooth", "xLights", "GIFs", "Phosphor"];

/** Small words that stay lower case in Title Case, unless they come first. */
export const TITLE_SMALL_WORDS = [
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
];

/**
 * Secondary (pink) buttons change the real lights straight away. A button whose words or
 * aria-label start with one of these is secondary, and no other button is.
 */
export const ON_THE_LIGHTS = /^(Play|Bake and play|Stop|Start the scheduler|Start test|Try)\b/;

/** Where the trash icon may appear outside the Delete component, and why. */
export const DELETE_TOOLS: { file: string; why: string }[] = [
  {
    file: "lib/components/sequence/TimelineTools.svelte",
    why: "A tool in the timeline's toolbar, beside Duplicate, with the Delete key",
  },
];

/**
 * Tailwind palette colours allowed on the stage, the dark backdrop behind the lights,
 * which stays dark in every theme. Everywhere else, colours come from the daisyUI theme.
 */
export const STAGE_CLASSES: { classes: string[]; why: string }[] = [
  {
    classes: ["bg-neutral-900"],
    why: "The stage itself: behind the 3D view, the display and the drawing editor's paper",
  },
  {
    classes: ["bg-neutral-900/70", "text-neutral-200"],
    why: "A legend floating on the stage",
  },
  { classes: ["text-neutral-400"], why: "Quiet words on the stage, such as Choose a model" },
  { classes: ["text-white"], why: "The drawing editor's lines, drawn in currentColor" },
  { classes: ["bg-black/60"], why: "Dimming the stage under a message, in the pop-out" },
];

/**
 * Colour literals in code that are values, not styles: what a colour setting starts at,
 * or a renderer's clear colour. Everything drawn on the stage is in lib/stage.ts.
 */
export const COLOUR_VALUES: { file: string; value: string; why: string }[] = [
  {
    file: "lib/components/sequence/EffectSettings.svelte",
    value: "#000000",
    why: "A colour setting with no value yet shows black in its picker",
  },
  {
    file: "lib/components/test/TestForm.svelte",
    value: "#ff0000",
    why: "The colour a light test starts at",
  },
  {
    file: "lib/components/ShowScene.svelte",
    value: "0x000000",
    why: "Clearing the picking buffer, which is never seen",
  },
];

/**
 * Where the window's own breakpoints (md:, lg:, xl:, 2xl:) may be used, and why. Page
 * layouts use container breakpoints (@3xl: and up) instead: from lg up the sidebar takes
 * 20rem, so the window's width isn't the room a page has.
 */
export const WINDOW_BREAKPOINTS: { file: string; why: string }[] = [
  { file: "routes/+layout.svelte", why: "The sidebar opens beside the page from lg up" },
  {
    file: "lib/components/Navbar.svelte",
    why: "The phone layout's bar hides when the sidebar opens",
  },
  { file: "lib/components/Sidebar.svelte", why: "The sidebar is outside the page" },
  {
    file: "routes/editor/[name]/+page.svelte",
    why: "The editor fills the window's height once the sidebar is open",
  },
  {
    file: "lib/components/sequence/TimelineTools.svelte",
    why: "Part of the editor's window-height layout",
  },
];

/** Where an alert may be solid rather than soft, and why. */
export const SOLID_ALERTS: { file: string; why: string }[] = [
  {
    file: "lib/components/Notifications.svelte",
    why: "Notifications float over the page, so they need to stand out from it",
  },
];

/** The gap scale, and what each step is for. Other gaps aren't used. */
export const GAPS: { step: number; for: string }[] = [
  { step: 1, for: "Within one thing: an icon and its text, a row of badges, a menu's items" },
  { step: 2, for: "Controls side by side: buttons, or an input and its button" },
  { step: 3, for: "Fields stacked in a form, panel or dialog" },
  { step: 4, for: "Between sections, such as the panels on a page" },
];
