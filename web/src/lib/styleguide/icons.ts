// The icon rules from the style guide (docs/internals/StyleGuide.md). The /styleguide page
// shows them, and styleguide.test.ts checks the web app follows them.
import type { Component } from "svelte";

import PhAlignLeftSimpleDuotone from "~icons/ph/align-left-simple-duotone";
import PhAlignRightSimpleDuotone from "~icons/ph/align-right-simple-duotone";
import PhArrowArcLeftDuotone from "~icons/ph/arrow-arc-left-duotone";
import PhArrowArcRightDuotone from "~icons/ph/arrow-arc-right-duotone";
import PhArrowFatDownDuotone from "~icons/ph/arrow-fat-down-duotone";
import PhArrowFatUpDuotone from "~icons/ph/arrow-fat-up-duotone";
import PhArrowLeftBold from "~icons/ph/arrow-left-bold";
import PhArrowLeftDuotone from "~icons/ph/arrow-left-duotone";
import PhArrowLineDownDuotone from "~icons/ph/arrow-line-down-duotone";
import PhArrowLineUpDuotone from "~icons/ph/arrow-line-up-duotone";
import PhArrowRightBold from "~icons/ph/arrow-right-bold";
import PhArrowSquareIn from "~icons/ph/arrow-square-in";
import PhArrowSquareInDuotone from "~icons/ph/arrow-square-in-duotone";
import PhArrowSquareOut from "~icons/ph/arrow-square-out";
import PhArrowSquareOutDuotone from "~icons/ph/arrow-square-out-duotone";
import PhArrowsClockwise from "~icons/ph/arrows-clockwise";
import PhArrowsClockwiseDuotone from "~icons/ph/arrows-clockwise-duotone";
import PhArrowsIn from "~icons/ph/arrows-in";
import PhArrowsInDuotone from "~icons/ph/arrows-in-duotone";
import PhArrowsLeftRight from "~icons/ph/arrows-left-right";
import PhArrowsLeftRightDuotone from "~icons/ph/arrows-left-right-duotone";
import PhArrowsOut from "~icons/ph/arrows-out";
import PhArrowsOutCardinal from "~icons/ph/arrows-out-cardinal";
import PhArrowsOutCardinalDuotone from "~icons/ph/arrows-out-cardinal-duotone";
import PhArrowsOutDuotone from "~icons/ph/arrows-out-duotone";
import PhBackspaceDuotone from "~icons/ph/backspace-duotone";
import PhCaretDown from "~icons/ph/caret-down";
import PhCaretDownDuotone from "~icons/ph/caret-down-duotone";
import PhCaretLeftDuotone from "~icons/ph/caret-left-duotone";
import PhCaretRightDuotone from "~icons/ph/caret-right-duotone";
import PhCheckCircleDuotone from "~icons/ph/check-circle-duotone";
import PhCheckFatDuotone from "~icons/ph/check-fat-duotone";
import PhCheckSquareDuotone from "~icons/ph/check-square-duotone";
import PhClipboardTextDuotone from "~icons/ph/clipboard-text-duotone";
import PhClockCountdown from "~icons/ph/clock-countdown";
import PhClockCountdownDuotone from "~icons/ph/clock-countdown-duotone";
import PhCopyDuotone from "~icons/ph/copy-duotone";
import PhCornersOut from "~icons/ph/corners-out";
import PhCornersOutDuotone from "~icons/ph/corners-out-duotone";
import PhCursorDuotone from "~icons/ph/cursor-duotone";
import PhDotsSixVertical from "~icons/ph/dots-six-vertical";
import PhDotsSixVerticalDuotone from "~icons/ph/dots-six-vertical-duotone";
import PhDownloadSimple from "~icons/ph/download-simple";
import PhDownloadSimpleDuotone from "~icons/ph/download-simple-duotone";
import PhEraserDuotone from "~icons/ph/eraser-duotone";
import PhFilmSlateDuotone from "~icons/ph/film-slate-duotone";
import PhFireDuotone from "~icons/ph/fire-duotone";
import PhFlagDuotone from "~icons/ph/flag-duotone";
import PhFloppyDiskDuotone from "~icons/ph/floppy-disk-duotone";
import PhGearDuotone from "~icons/ph/gear-duotone";
import PhGithubLogoDuotone from "~icons/ph/github-logo-duotone";
import PhHandDuotone from "~icons/ph/hand-duotone";
import PhHouseLineDuotone from "~icons/ph/house-line-duotone";
import PhInfoDuotone from "~icons/ph/info-duotone";
import PhKeyDuotone from "~icons/ph/key-duotone";
import PhLightbulbFilamentDuotone from "~icons/ph/lightbulb-filament-duotone";
import PhLink from "~icons/ph/link";
import PhLinkBreak from "~icons/ph/link-break";
import PhLinkBreakDuotone from "~icons/ph/link-break-duotone";
import PhLinkDuotone from "~icons/ph/link-duotone";
import PhList from "~icons/ph/list";
import PhListDuotone from "~icons/ph/list-duotone";
import PhMagnetDuotone from "~icons/ph/magnet-duotone";
import PhMagnifyingGlassDuotone from "~icons/ph/magnifying-glass-duotone";
import PhMicrophoneStageDuotone from "~icons/ph/microphone-stage-duotone";
import PhMusicNotesDuotone from "~icons/ph/music-notes-duotone";
import PhPathDuotone from "~icons/ph/path-duotone";
import PhPauseDuotone from "~icons/ph/pause-duotone";
import PhPencilLineDuotone from "~icons/ph/pencil-line-duotone";
import PhPencilSimpleDuotone from "~icons/ph/pencil-simple-duotone";
import PhPlayDuotone from "~icons/ph/play-duotone";
import PhPlugsDuotone from "~icons/ph/plugs-duotone";
import PhPlus from "~icons/ph/plus";
import PhPlusCircleDuotone from "~icons/ph/plus-circle-duotone";
import PhPlusDuotone from "~icons/ph/plus-duotone";
import PhQuestionDuotone from "~icons/ph/question-duotone";
import PhQuestionMark from "~icons/ph/question-mark";
import PhQuestionMarkDuotone from "~icons/ph/question-mark-duotone";
import PhRepeat from "~icons/ph/repeat";
import PhRepeatDuotone from "~icons/ph/repeat-duotone";
import PhSelection from "~icons/ph/selection";
import PhSelectionDuotone from "~icons/ph/selection-duotone";
import PhShapesDuotone from "~icons/ph/shapes-duotone";
import PhSpeakerHighDuotone from "~icons/ph/speaker-high-duotone";
import PhSpeakerSlashDuotone from "~icons/ph/speaker-slash-duotone";
import PhSpinner from "~icons/ph/spinner";
import PhSpinnerDuotone from "~icons/ph/spinner-duotone";
import PhSquareDuotone from "~icons/ph/square-duotone";
import PhStackDuotone from "~icons/ph/stack-duotone";
import PhStackPlusDuotone from "~icons/ph/stack-plus-duotone";
import PhStopDuotone from "~icons/ph/stop-duotone";
import PhSunDuotone from "~icons/ph/sun-duotone";
import PhTestTubeDuotone from "~icons/ph/test-tube-duotone";
import PhTimerDuotone from "~icons/ph/timer-duotone";
import PhTrashDuotone from "~icons/ph/trash-duotone";
import PhUploadSimple from "~icons/ph/upload-simple";
import PhUploadSimpleDuotone from "~icons/ph/upload-simple-duotone";
import PhUsersThree from "~icons/ph/users-three";
import PhUsersThreeDuotone from "~icons/ph/users-three-duotone";
import PhWarningCircleDuotone from "~icons/ph/warning-circle-duotone";
import PhWarningDuotone from "~icons/ph/warning-duotone";
import PhX from "~icons/ph/x";
import PhXBold from "~icons/ph/x-bold";
import PhXDuotone from "~icons/ph/x-duotone";

export type Icon = { name: string; icon: Component };
const icon = (name: string, component: Component): Icon => ({ name, icon: component });

/** How much of an icon's duotone tint has a line within 3px of its edge, at 128px. */
export type Measured = { traced: number; regular: Icon; duotone: Icon };
const measured = (traced: number, regular: Icon, duotone: Icon): Measured => ({
  traced,
  regular,
  duotone,
});

/** Duotone icons need at least this much of their tint's edge traced by a line. */
export const TRACED_THRESHOLD = 90;

/** Icons whose tint is a box behind the drawing, so they're drawn regular. */
export const BOX_TINT: Measured[] = [
  measured(86, icon("selection", PhSelection), icon("selection-duotone", PhSelectionDuotone)),
  measured(
    85,
    icon("arrows-out-cardinal", PhArrowsOutCardinal),
    icon("arrows-out-cardinal-duotone", PhArrowsOutCardinalDuotone),
  ),
  measured(77, icon("arrows-out", PhArrowsOut), icon("arrows-out-duotone", PhArrowsOutDuotone)),
  measured(
    77,
    icon("arrows-left-right", PhArrowsLeftRight),
    icon("arrows-left-right-duotone", PhArrowsLeftRightDuotone),
  ),
  measured(77, icon("link-break", PhLinkBreak), icon("link-break-duotone", PhLinkBreakDuotone)),
  measured(76, icon("list", PhList), icon("list-duotone", PhListDuotone)),
  measured(
    73,
    icon("arrows-clockwise", PhArrowsClockwise),
    icon("arrows-clockwise-duotone", PhArrowsClockwiseDuotone),
  ),
  measured(
    67,
    icon("corners-out", PhCornersOut),
    icon("corners-out-duotone", PhCornersOutDuotone),
  ),
  measured(
    55,
    icon("upload-simple", PhUploadSimple),
    icon("upload-simple-duotone", PhUploadSimpleDuotone),
  ),
  measured(
    52,
    icon("download-simple", PhDownloadSimple),
    icon("download-simple-duotone", PhDownloadSimpleDuotone),
  ),
  measured(41, icon("spinner", PhSpinner), icon("spinner-duotone", PhSpinnerDuotone)),
  measured(5, icon("arrows-in", PhArrowsIn), icon("arrows-in-duotone", PhArrowsInDuotone)),
  measured(
    0,
    icon("question-mark", PhQuestionMark),
    icon("question-mark-duotone", PhQuestionMarkDuotone),
  ),
  measured(
    0,
    icon("dots-six-vertical", PhDotsSixVertical),
    icon("dots-six-vertical-duotone", PhDotsSixVerticalDuotone),
  ),
  measured(17, icon("plus", PhPlus), icon("plus-duotone", PhPlusDuotone)),
  measured(6, icon("x", PhX), icon("x-duotone", PhXDuotone)),
];

/** Icons just over the threshold, so they're drawn duotone. */
export const NEAR_THRESHOLD: Measured[] = [
  measured(
    97,
    icon("users-three", PhUsersThree),
    icon("users-three-duotone", PhUsersThreeDuotone),
  ),
  measured(
    96,
    icon("clock-countdown", PhClockCountdown),
    icon("clock-countdown-duotone", PhClockCountdownDuotone),
  ),
  measured(
    92,
    icon("arrow-square-in", PhArrowSquareIn),
    icon("arrow-square-in-duotone", PhArrowSquareInDuotone),
  ),
  measured(
    91,
    icon("arrow-square-out", PhArrowSquareOut),
    icon("arrow-square-out-duotone", PhArrowSquareOutDuotone),
  ),
  measured(91, icon("repeat", PhRepeat), icon("repeat-duotone", PhRepeatDuotone)),
];

/** Drawn regular to match their partner, which has a box tint. */
export const FAMILY: { icon: Icon; rule: Icon; partner: string; why: string }[] = [
  {
    icon: icon("link", PhLink),
    rule: icon("link-duotone", PhLinkDuotone),
    partner: "link-break",
    why: "Beside link-break on the Playlists page, showing attached or detached",
  },
];

/** Small structural marks, drawn regular, and the only files they're used in. */
export const STRUCTURAL: { icon: Icon; rule: Icon; files: string[]; why: string }[] = [
  {
    icon: icon("caret-down", PhCaretDown),
    rule: icon("caret-down-duotone", PhCaretDownDuotone),
    files: ["lib/components/Panel.svelte", "lib/components/sequence/EffectPicker.svelte"],
    why: "Opens and closes a panel or picker",
  },
  {
    icon: icon("arrow-square-out", PhArrowSquareOut),
    rule: icon("arrow-square-out-duotone", PhArrowSquareOutDuotone),
    files: ["lib/components/Sidebar.svelte"],
    why: "Marks the sidebar's link to the API docs as opening elsewhere",
  },
];

/** The only bold icons. */
export const BOLD: { icon: Icon; why: string }[] = [
  { icon: icon("x-bold", PhXBold), why: "Remove from a list, close" },
  { icon: icon("arrow-left-bold", PhArrowLeftBold), why: "Sync: pull" },
  { icon: icon("arrow-right-bold", PhArrowRightBold), why: "Sync: push" },
];

/** One icon per action. */
export const ACTIONS: { action: string; icons: Icon[] }[] = [
  { action: "Add, create, new", icons: [icon("plus-circle-duotone", PhPlusCircleDuotone)] },
  { action: "Edit, rename", icons: [icon("pencil-simple-duotone", PhPencilSimpleDuotone)] },
  { action: "Delete", icons: [icon("trash-duotone", PhTrashDuotone)] },
  { action: "Remove from a list, close", icons: [icon("x-bold", PhXBold)] },
  { action: "Save", icons: [icon("floppy-disk-duotone", PhFloppyDiskDuotone)] },
  { action: "Copy, duplicate", icons: [icon("copy-duotone", PhCopyDuotone)] },
  {
    action: "Move up, move down",
    icons: [
      icon("arrow-fat-up-duotone", PhArrowFatUpDuotone),
      icon("arrow-fat-down-duotone", PhArrowFatDownDuotone),
    ],
  },
  {
    action: "Undo, redo",
    icons: [
      icon("arrow-arc-left-duotone", PhArrowArcLeftDuotone),
      icon("arrow-arc-right-duotone", PhArrowArcRightDuotone),
    ],
  },
  {
    action: "Upload, download",
    icons: [icon("upload-simple", PhUploadSimple), icon("download-simple", PhDownloadSimple)],
  },
  { action: "Refresh", icons: [icon("arrows-clockwise", PhArrowsClockwise)] },
  { action: "Snap", icons: [icon("magnet-duotone", PhMagnetDuotone)] },
  {
    action: "Play, pause, stop",
    icons: [
      icon("play-duotone", PhPlayDuotone),
      icon("pause-duotone", PhPauseDuotone),
      icon("stop-duotone", PhStopDuotone),
    ],
  },
  { action: "Bake", icons: [icon("fire-duotone", PhFireDuotone)] },
  { action: "Loading", icons: [icon("spinner", PhSpinner)] },
  { action: "Drag handle", icons: [icon("dots-six-vertical", PhDotsSixVertical)] },
  {
    action: "A light",
    icons: [icon("lightbulb-filament-duotone", PhLightbulbFilamentDuotone)],
  },
  { action: "Warning", icons: [icon("warning-duotone", PhWarningDuotone)] },
  { action: "Done: all is well", icons: [icon("check-circle-duotone", PhCheckCircleDuotone)] },
  {
    action: "Done: chosen or not",
    icons: [
      icon("check-square-duotone", PhCheckSquareDuotone),
      icon("square-duotone", PhSquareDuotone),
    ],
  },
  { action: "Done: everything else", icons: [icon("check-fat-duotone", PhCheckFatDuotone)] },
];

/** Every icon the web app uses, and what for. A test checks this matches the code. */
export const USES: { area: string; icons: (Icon & { use: string })[] }[] = [
  {
    area: "Every page",
    icons: [
      { ...icon("list", PhList), use: "Navbar: open the menu on a phone" },
      { ...icon("arrow-square-out", PhArrowSquareOut), use: "Sidebar: API docs (structural)" },
      { ...icon("spinner", PhSpinner), use: "Loading, everywhere (spins)" },
      { ...icon("check-circle-duotone", PhCheckCircleDuotone), use: "Notifications: success" },
      { ...icon("info-duotone", PhInfoDuotone), use: "Notifications: info" },
      { ...icon("question-duotone", PhQuestionDuotone), use: "Notifications: question" },
      {
        ...icon("warning-circle-duotone", PhWarningCircleDuotone),
        use: "Notifications: error",
      },
      {
        ...icon("caret-down", PhCaretDown),
        use: "Panel, EffectPicker: open/close (structural)",
      },
    ],
  },
  {
    area: "Dialogs",
    icons: [
      { ...icon("floppy-disk-duotone", PhFloppyDiskDuotone), use: "Save" },
      { ...icon("trash-duotone", PhTrashDuotone), use: "Delete" },
      { ...icon("question-mark", PhQuestionMark), use: "Delete: 'Are you sure?'" },
    ],
  },
  {
    area: "Dashboard, Display, Config",
    icons: [
      {
        ...icon("check-circle-duotone", PhCheckCircleDuotone),
        use: "Dashboard: nothing needs attention; Sync: all the same",
      },
      { ...icon("warning-duotone", PhWarningDuotone), use: "Needs attention; problems" },
      { ...icon("stop-duotone", PhStopDuotone), use: "Dashboard, Test Lights: Stop" },
      { ...icon("test-tube-duotone", PhTestTubeDuotone), use: "Display: Start Test" },
      { ...icon("sun-duotone", PhSunDuotone), use: "Display: brightness" },
      {
        ...icon("corners-out", PhCornersOut),
        use: "Display, Layout: Zoom to model, Zoom to fit",
      },
      { ...icon("arrows-out", PhArrowsOut), use: "Display: Full screen" },
      { ...icon("arrows-in", PhArrowsIn), use: "Display: Exit full screen" },
      { ...icon("speaker-high-duotone", PhSpeakerHighDuotone), use: "Config: sound on" },
      { ...icon("speaker-slash-duotone", PhSpeakerSlashDuotone), use: "Config: muted" },
    ],
  },
  {
    area: "List pages",
    icons: [
      {
        ...icon("arrows-clockwise", PhArrowsClockwise),
        use: "Refresh; Pictures: Convert again",
      },
      {
        ...icon("plus-circle-duotone", PhPlusCircleDuotone),
        use: "Add, create, new — everywhere",
      },
      {
        ...icon("pencil-simple-duotone", PhPencilSimpleDuotone),
        use: "Edit, rename — everywhere",
      },
      { ...icon("upload-simple", PhUploadSimple), use: "Upload" },
      { ...icon("download-simple", PhDownloadSimple), use: "Download" },
      { ...icon("fire-duotone", PhFireDuotone), use: "Bake" },
      {
        ...icon("clock-countdown-duotone", PhClockCountdownDuotone),
        use: "Sequences: upload waiting",
      },
      { ...icon("check-fat-duotone", PhCheckFatDuotone), use: "Upload done; Finish; Done" },
      { ...icon("link", PhLink), use: "Playlists: made from a project (family)" },
      { ...icon("link-break", PhLinkBreak), use: "Playlists: Detach" },
      { ...icon("arrow-fat-up-duotone", PhArrowFatUpDuotone), use: "Move up — everywhere" },
      {
        ...icon("arrow-fat-down-duotone", PhArrowFatDownDuotone),
        use: "Move down — everywhere",
      },
      { ...icon("x-bold", PhXBold), use: "Remove, close — everywhere" },
      { ...icon("copy-duotone", PhCopyDuotone), use: "Copy, duplicate" },
      { ...icon("key-duotone", PhKeyDuotone), use: "Buttons: New key" },
      { ...icon("dots-six-vertical", PhDotsSixVertical), use: "Drag handle" },
    ],
  },
  {
    area: "Sync, Release notes",
    icons: [
      { ...icon("arrows-left-right", PhArrowsLeftRight), use: "Sync: Compare" },
      { ...icon("arrow-right-bold", PhArrowRightBold), use: "Sync: Push" },
      { ...icon("arrow-left-bold", PhArrowLeftBold), use: "Sync: Pull" },
      { ...icon("github-logo-duotone", PhGithubLogoDuotone), use: "Release notes: on GitHub" },
    ],
  },
  {
    area: "Layout",
    icons: [
      { ...icon("backspace-duotone", PhBackspaceDuotone), use: "Remove last point" },
      {
        ...icon("check-square-duotone", PhCheckSquareDuotone),
        use: "Group: model in the group",
      },
      { ...icon("square-duotone", PhSquareDuotone), use: "Group: model not in it" },
      { ...icon("pencil-line-duotone", PhPencilLineDuotone), use: "Trace" },
      { ...icon("arrows-out-cardinal", PhArrowsOutCardinal), use: "Move" },
      { ...icon("repeat-duotone", PhRepeatDuotone), use: "Turn; editor markers: repeats" },
      { ...icon("shapes-duotone", PhShapesDuotone), use: "Shape" },
      { ...icon("magnet-duotone", PhMagnetDuotone), use: "Snap — everywhere" },
      { ...icon("path-duotone", PhPathDuotone), use: "Data order" },
      { ...icon("house-line-duotone", PhHouseLineDuotone), use: "Stick to house" },
      { ...icon("arrow-arc-left-duotone", PhArrowArcLeftDuotone), use: "Undo — everywhere" },
      { ...icon("arrow-arc-right-duotone", PhArrowArcRightDuotone), use: "Redo — everywhere" },
      {
        ...icon("lightbulb-filament-duotone", PhLightbulbFilamentDuotone),
        use: "A light; Editor: Bake and play",
      },
      { ...icon("eraser-duotone", PhEraserDuotone), use: "Drawing: eraser" },
      { ...icon("selection", PhSelection), use: "Drawing: select" },
      { ...icon("caret-left-duotone", PhCaretLeftDuotone), use: "Drawing: layer in front" },
      { ...icon("caret-right-duotone", PhCaretRightDuotone), use: "Drawing: layer behind" },
      { ...icon("arrows-left-right", PhArrowsLeftRight), use: "Drawing: Reverse data order" },
      { ...icon("arrow-line-down-duotone", PhArrowLineDownDuotone), use: "Drawing: Forwards" },
      { ...icon("arrow-line-up-duotone", PhArrowLineUpDuotone), use: "Drawing: Back" },
    ],
  },
  {
    area: "Sequence editor",
    icons: [
      { ...icon("film-slate-duotone", PhFilmSlateDuotone), use: "Editor list: a project" },
      { ...icon("music-notes-duotone", PhMusicNotesDuotone), use: "Editor list: its audio" },
      { ...icon("stack-duotone", PhStackDuotone), use: "Editor list: its layers" },
      { ...icon("arrow-left-duotone", PhArrowLeftDuotone), use: "Back to the list" },
      { ...icon("arrow-square-out-duotone", PhArrowSquareOutDuotone), use: "Pop out; Show it" },
      { ...icon("arrow-square-in-duotone", PhArrowSquareInDuotone), use: "Bring it back" },
      { ...icon("play-duotone", PhPlayDuotone), use: "Play" },
      { ...icon("pause-duotone", PhPauseDuotone), use: "Pause" },
      { ...icon("users-three-duotone", PhUsersThreeDuotone), use: "Edit Groups" },
      { ...icon("align-left-simple-duotone", PhAlignLeftSimpleDuotone), use: "Start here" },
      { ...icon("align-right-simple-duotone", PhAlignRightSimpleDuotone), use: "End here" },
      { ...icon("stack-plus-duotone", PhStackPlusDuotone), use: "Duplicate; Duplicate layer" },
      { ...icon("clipboard-text-duotone", PhClipboardTextDuotone), use: "Paste" },
      { ...icon("cursor-duotone", PhCursorDuotone), use: "Select tool" },
      { ...icon("hand-duotone", PhHandDuotone), use: "Pan tool" },
      { ...icon("timer-duotone", PhTimerDuotone), use: "Seconds" },
      { ...icon("magnifying-glass-duotone", PhMagnifyingGlassDuotone), use: "Zoom" },
      { ...icon("flag-duotone", PhFlagDuotone), use: "Markers lane" },
      { ...icon("microphone-stage-duotone", PhMicrophoneStageDuotone), use: "Lyrics track" },
      { ...icon("gear-duotone", PhGearDuotone), use: "Layer/track settings" },
      { ...icon("plugs-duotone", PhPlugsDuotone), use: "Pop-out: lost the editor" },
    ],
  },
];
