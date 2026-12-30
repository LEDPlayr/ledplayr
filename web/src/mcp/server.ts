/** The tools an AI can use to build a show. See docs/internals/MCP.md. */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { GroupMember } from "#lib/client/index.js";
import type { Dimension } from "#lib/effects.js";

import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  fileUpload,
  getSystem,
  listMedia,
  listPlaylists,
  listPlaylistsNumbered,
  listProjects,
  listSchedules,
  listSequences,
  newPlaylist,
  newSchedule,
} from "#lib/client/index.js";
import { DIMENSIONS, dimensionsOf, EFFECTS } from "#lib/effects.js";
import { indexLayout, memberName } from "#lib/layout.js";
import { loadDictionary } from "#lib/lipSync.js";
import { projectNameProblem } from "#lib/projectName.js";
import { DEFAULT_STEP_TIME_MS, PROJECT_VERSION, totalFrames } from "#lib/sequenceProject.js";
import { newId } from "#lib/utils.js";
import {
  buildClips,
  buildLayer,
  changeClip,
  describeEffect,
  describeProject,
  effectOf,
  findTarget,
  usable,
} from "./build.js";
import { patiently } from "./jobs.js";
import { lookUpLyrics, lyricsTrack } from "./lyrics.js";
import { encodePng } from "./png.js";
import { drawFrames, drawTimeline } from "./render.js";
import { buildModel, modelInput, point, toRadians } from "./shapes.js";
import {
  bake,
  changeLayout,
  changeProject,
  frameDrawer,
  lengthOf,
  loadIndex,
  loadLayout,
  loadProject,
  loadScenes,
  projectExists,
  read,
  storeProject,
  studySong,
  transcribe,
} from "./show.js";
import { helpersInstalled } from "./songHelpers.js";

const INSTRUCTIONS = `LEDPlayr plays light shows on addressable LEDs. These tools build a show: a layout of models (the lights), and projects, which are layers of effect clips timed to a song and baked into sequences that can be played.

A good order to work in:
1. get_show, to see the layout, songs and what's there already.
2. analyse_song, for its beats, bars and sections. You can't hear it, so ask the person what the song is, and check with them if the sections look wrong.
3. list_effects, then get_effects for the settings of those you'll use.
4. create_project, then add_layers. Start and end clips on the beats and sections. Later layers are drawn over earlier ones.
5. preview, both as frames and as a timeline, and fix what doesn't look right. Do this before saying it's done.
6. bake_project once the person's happy, then create_playlist.

All times are in seconds from the start of the project. Give each section its own look, save the brightest and busiest for the loudest sections, and leave some lights off in the quiet ones. Avoid flashing the whole show quickly: more than three flashes a second can trigger seizures.

Nothing here plays on the lights. The person copies the show to the LEDPlayr that plays it from the Sync page.`;

const text = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
});

const round = (n: number) => Math.round(n * 1000) / 1000;

const READS = { readOnlyHint: true, openWorldHint: false };
const ADDS = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const CHANGES = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const seconds = z.number().min(0);
const projectName = z.string().describe("The project's name");

const transition = z.object({
  kind: z.enum(["fade", "wipe", "middle", "dissolve"]),
  seconds: z.number().positive(),
  direction: z
    .enum(["up", "down", "left", "right", "out", "in"])
    .optional()
    .describe("up, down, left or right for a wipe; out or in for the middle"),
  softness: z.number().min(0).max(1).optional(),
});

const effectFields = {
  dimension: z
    .enum(DIMENSIONS as [Dimension, ...Dimension[]])
    .optional()
    .describe("Where it runs. Each effect has a default."),
  settings: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Only those that differ from the defaults. Colours are "#rrggbb".'),
  camera: z
    .string()
    .optional()
    .describe("A saved camera a 2d effect is seen through. It's seen from the front if not."),
  top_down: z.boolean().optional().describe("A 2d effect is seen from above instead"),
};

const speed = z
  .number()
  .positive()
  .max(100)
  .optional()
  .describe("How fast the effect runs: 1 is normal");

const clip = z
  .object({
    effect: z.string().describe("Its id, from list_effects"),
    ...effectFields,
    start: seconds.optional(),
    end: seconds.optional(),
    starts: z
      .array(seconds)
      .min(1)
      .max(2000)
      .optional()
      .describe("Instead of start and end: the same clip at each of these times, for `length`"),
    length: z.number().positive().optional(),
    speed,
    transition_in: transition.optional(),
    transition_out: transition.optional(),
  })
  .strict();

const layerFields = {
  blend_mode: z
    .enum(["normal", "screen", "darken", "lighten", "multiply", "add"])
    .optional()
    .describe("How it's mixed with the layers below"),
  opacity: z.number().min(0).max(100).optional(),
  group_as_one: z
    .boolean()
    .optional()
    .describe("For a group: effects run across all of it, rather than on each member"),
};

const layer = z
  .object({
    target: z
      .string()
      .describe('"all", or a model or group by name or ID, or a submodel as "Model / Part"'),
    ...layerFields,
    clips: z.array(clip).describe("They can't overlap in a layer"),
  })
  .strict();

const FRAMES_A_SECOND = [20, 25, 40, 50] as const;

export function createServer(address: string): McpServer {
  const server = new McpServer(
    { name: "ledplayr", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );

  // --- The show

  server.registerTool(
    "get_show",
    {
      description:
        "What's on this LEDPlayr: its layout, cameras, audio, projects, sequences, playlists and schedules. Start here.",
      annotations: READS,
    },
    async () => {
      const [layout, scenes, system, media, projects, sequences, playlists, schedules] =
        await Promise.all([
          loadLayout(),
          loadScenes(),
          getSystem(),
          listMedia(),
          listProjects(),
          listSequences(),
          listPlaylists(),
          listSchedules(),
        ]);
      const index = indexLayout(layout);
      return text({
        ledplayr: { address, version: system.data?.version },
        models: layout.models.map((m) => {
          const nodes = index.models.get(m.id)?.nodes ?? [];
          const span = (axis: "x" | "y" | "z") =>
            nodes.length === 0
              ? []
              : [
                  round(nodes.reduce((a, n) => Math.min(a, n[axis]), Infinity)),
                  round(nodes.reduce((a, n) => Math.max(a, n[axis]), -Infinity)),
                ];
          return {
            name: m.name,
            id: m.id,
            lights: m.nodes.length,
            strands: m.strands.length,
            from_to_metres: { x: span("x"), y: span("y"), z: span("z") },
            submodels: m.submodels.map((s) => s.name),
          };
        }),
        groups: layout.groups.map((g) => ({
          name: g.name,
          id: g.id,
          members: g.members.map((m) => memberName(layout, m)),
        })),
        controllers: layout.controllers.map((c) => ({
          name: c.name,
          address: c.address,
          enabled: c.enabled,
          models: c.wiring.flatMap((w) =>
            "model_id" in w ? [layout.models.find((m) => m.id === w.model_id)?.name] : [],
          ),
        })),
        cameras: scenes.map((s) => s.name),
        audio: read(media, "list the audio")
          .filter((m) => !m.baked_from)
          .map((m) => ({ file: m.name, seconds: m.seconds ?? undefined })),
        projects: read(projects, "list the projects").map((p) => ({
          name: p.name,
          seconds: (p.duration_frames * p.step_time_ms) / 1000,
          needs_baking: p.needs_baking ?? false,
        })),
        sequences: read(sequences, "list the sequences").map((s) => ({
          name: s.name,
          seconds: (s.frame_count * s.step_time_ms) / 1000,
          baked_from: s.source_project ?? undefined,
        })),
        playlists: read(playlists, "list the playlists").map((p) => ({
          name: p.name,
          sequences: p.entries.map((e) => e.sequence),
        })),
        schedules: read(schedules, "list the schedules"),
      });
    },
  );

  // --- The layout

  server.registerTool(
    "add_models",
    {
      description:
        "Adds models, which are strings of lights in a shape, to the layout. Positions are in metres. For real lights, their numbers and order must match how they're wired, so ask rather than guess.",
      inputSchema: { models: z.array(modelInput).min(1).max(200) },
      annotations: ADDS,
    },
    async ({ models }) => {
      const added = await changeLayout((layout) =>
        models.map((input) => {
          if (layout.models.some((m) => m.name.toLowerCase() === input.name.toLowerCase())) {
            throw new Error(`There's already a model called ${input.name}`);
          }
          const model = buildModel(input);
          layout.models.push(model);
          return { name: model.name, id: model.id, lights: model.nodes.length };
        }),
      );
      return text({ added });
    },
  );

  server.registerTool(
    "move_model",
    {
      description: "Changes where a model is, or which way it's turned.",
      inputSchema: {
        model: z.string().describe("Its name or ID"),
        position: point.optional(),
        rotation: z
          .tuple([z.number(), z.number(), z.number()])
          .optional()
          .describe("Degrees around x, y and z"),
      },
      annotations: CHANGES,
    },
    async ({ model, position, rotation }) => {
      await changeLayout((layout) => {
        const target = findTarget(indexLayout(layout), model);
        const found =
          target.type === "model" && layout.models.find((m) => m.id === target.model_id);
        if (!found) throw new Error(`${model} isn't a model`);
        if (position) found.placement.position = position;
        if (rotation) found.placement.rotation = toRadians(rotation);
      });
      return text("Moved");
    },
  );

  server.registerTool(
    "save_group",
    {
      description:
        "Makes a group of models and submodels, or replaces the members of one. Effects run through them in the order given.",
      inputSchema: {
        name: z.string().trim().min(1),
        members: z
          .array(z.string())
          .min(1)
          .describe('Models, or submodels as "Model / Part", by name or ID'),
      },
      annotations: CHANGES,
    },
    async ({ name, members }) => {
      await changeLayout((layout) => {
        const index = indexLayout(layout);
        const found = members.map((member): GroupMember => {
          const target = findTarget(index, member);
          if (target.type === "model") return { kind: "model", model_id: target.model_id };
          if (target.type === "submodel") {
            const { model_id, submodel_id } = target;
            return { kind: "submodel", model_id, submodel_id };
          }
          throw new Error(`${member} isn't a model or submodel`);
        });
        const same = (n: string) => n.toLowerCase() === name.toLowerCase();
        if (layout.models.some((m) => same(m.name))) {
          throw new Error(`There's a model called ${name}, so the group needs another name`);
        }
        const group = layout.groups.find((g) => same(g.name));
        if (group) group.members = found;
        else layout.groups.push({ id: newId(), name, members: found });
      });
      return text("Saved");
    },
  );

  server.registerTool(
    "save_controller",
    {
      description:
        "Adds a controller, or replaces the address and wiring of one. It must be a DDP controller, such as WLED. Ask for its address and what's wired to it, in order: don't guess.",
      inputSchema: {
        name: z.string().trim().min(1),
        address: z.ipv4(),
        models: z.array(z.string()).describe("Names or IDs, in the order they're wired"),
      },
      annotations: CHANGES,
    },
    async ({ name, address, models }) => {
      await changeLayout((layout) => {
        const index = indexLayout(layout);
        const wiring = models.map((model) => {
          const target = findTarget(index, model);
          if (target.type !== "model") throw new Error(`${model} isn't a model`);
          return { model_id: target.model_id };
        });
        const found = layout.controllers.find(
          (c) => c.name.toLowerCase() === name.toLowerCase(),
        );
        if (found?.wiring.some((w) => !("model_id" in w) || w.range)) {
          throw new Error(
            `${name} has skipped lights or parts of models on it, so change its wiring on the Controllers page`,
          );
        }
        if (found) Object.assign(found, { address, wiring });
        else layout.controllers.push({ id: newId(), name, address, enabled: true, wiring });
      });
      return text("Saved");
    },
  );

  // --- Songs

  server.registerTool(
    "upload_audio",
    {
      description:
        "Uploads a song from this computer to LEDPlayr. Only upload a file the person has asked for.",
      inputSchema: { path: z.string().describe("The file's whole path") },
      annotations: ADDS,
    },
    async ({ path }) => {
      const name = basename(path);
      if (!/\.(mp3|flac|ogg|oga|wav|m4a|aac|opus|wma|aiff?)$/i.test(name)) {
        throw new Error(`${name} isn't audio`);
      }
      if (read(await listMedia(), "list the audio").some((m) => m.name === name)) {
        throw new Error(`There's already audio called ${name}`);
      }
      const file = new File([await readFile(path)], name);
      read(await fileUpload({ body: { file } }), `upload ${name}`);
      return text({ uploaded: name });
    },
  );

  server.registerTool(
    "analyse_song",
    {
      description:
        "A song's tempo, beats, bars and sections, with how loud each section is from 0 to 1. It uses helper programs if they're installed, which can take minutes the first time, and says which others would help. Sections found without them are letters: those with the same letter sound alike.",
      inputSchema: {
        file: z.string().describe("Audio from get_show"),
        use_helpers: z
          .boolean()
          .default(true)
          .describe("False for a quick answer without helper programs"),
      },
      annotations: READS,
    },
    async ({ file, use_helpers }) => {
      const studied = await patiently(`song ${use_helpers} ${file}`, () =>
        studySong(file, use_helpers),
      );
      if ("still_working" in studied) return text(studied);
      const { song, found_by, problems } = studied;
      return text({
        seconds: round(song.duration),
        beats_a_minute: Math.round(song.bpm * 10) / 10,
        found_by,
        problems: problems.length ? problems : undefined,
        sections: song.sections.map((s) => ({
          label: s.label,
          start: round(s.start),
          end: round(s.end),
          energy: Math.round(s.energy * 100) / 100,
        })),
        downbeats: song.downbeats.map(round),
        beats: song.beats.map(round),
        helpers: await helpersInstalled(),
      });
    },
  );

  server.registerTool(
    "find_lyrics",
    {
      description:
        "Looks a song's lyrics up on lrclib.net, a free website, often with when each line starts. It's sent the song's title and artist, and nothing else. Check the length matches the song's: other versions have other times.",
      inputSchema: { title: z.string().min(1), artist: z.string().optional() },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ title, artist }) => {
      const found = await lookUpLyrics(title, artist);
      // The first few, as they're long and mostly the same
      return text(found.length > 0 ? { found: found.slice(0, 3) } : "Nothing was found");
    },
  );

  server.registerTool(
    "hear_lyrics",
    {
      description:
        "Listens for a song's words and when they're sung, with Whisper, if it's installed. It can take many minutes the first time, and mishears some words when they're sung.",
      inputSchema: {
        file: z.string().describe("Audio from get_show"),
        language: z.string().max(20).optional().describe('Such as "en", if it\'s known'),
      },
      annotations: READS,
    },
    async ({ file, language }) => {
      const heard = await patiently(`words ${language} ${file}`, () =>
        transcribe(file, language),
      );
      if ("still_working" in heard) return text(heard);
      if (!heard.result) {
        throw new Error(
          heard.problems.join("\n") ||
            "Nothing that can hear words is installed: whisperx, whisper-ctranslate2 or whisper",
        );
      }
      return text({
        heard_by: heard.by,
        problems: heard.problems.length ? heard.problems : undefined,
        lines: heard.result.map((l) => ({
          text: l.text,
          start: round(l.start),
          end: round(l.end),
        })),
      });
    },
  );

  // --- Projects

  server.registerTool(
    "list_effects",
    {
      description: "Every effect, and the dimensions each can run in.",
      annotations: READS,
    },
    async () =>
      text({
        dimensions: {
          any: "on each light by itself",
          "1d": "along the wire",
          "2d": "across a view of the lights, from the front if no camera's given",
          "3d": "through the space they're in, in metres",
        },
        effects: EFFECTS.filter(usable).map((e) => ({
          id: e.id,
          name: e.name,
          group: e.group,
          dimensions: dimensionsOf(e),
        })),
        music: "Effects in the Music group follow the song by themselves",
      }),
  );

  server.registerTool(
    "get_effects",
    {
      description: "The settings of some effects, with their defaults and limits.",
      inputSchema: { effects: z.array(z.string()).min(1).max(30) },
      annotations: READS,
    },
    async ({ effects }) => text(effects.map((id) => describeEffect(effectOf(id)))),
  );

  server.registerTool(
    "create_project",
    {
      description: "Starts a project, with a song from the beginning if one's given.",
      inputSchema: {
        name: z.string(),
        audio: z.string().optional().describe("Audio from get_show"),
        frames_per_second: z.literal(FRAMES_A_SECOND).default(40),
        seconds: z.number().positive().max(7200).optional().describe("If there's no song"),
      },
      annotations: ADDS,
    },
    async ({ name, audio, frames_per_second, seconds: length }) => {
      const wanted = name.trim();
      const problem = projectNameProblem(wanted, (await projectExists(wanted)) ? [wanted] : []);
      if (problem) throw new Error(problem);
      const step = 1000 / frames_per_second || DEFAULT_STEP_TIME_MS;
      const duration = audio ? await lengthOf(audio) : (length ?? 0);
      const frames = Math.max(1, Math.floor((duration * 1000) / step));
      await storeProject({
        version: PROJECT_VERSION,
        name: wanted,
        step_time_ms: step,
        duration_frames: frames,
        audio_clips: audio
          ? [
              {
                id: newId(),
                file: audio,
                start_frame: 0,
                length_frames: frames,
                source_offset_seconds: 0,
              },
            ]
          : [],
        lyrics: [],
        layers: [],
      });
      return text({ created: wanted, seconds: (frames * step) / 1000 });
    },
  );

  server.registerTool(
    "get_project",
    {
      description: "A project's layers and clips, with their IDs, and its chapters and lyrics.",
      inputSchema: { project: projectName },
      annotations: READS,
    },
    async ({ project }) => text(describeProject(await loadProject(project), await loadIndex())),
  );

  server.registerTool(
    "add_layers",
    {
      description:
        "Adds layers of clips to a project, each drawn over those before it. All are added, or none if there's a mistake. An open editor doesn't see the change until it's reloaded, and saving there would undo it, so ask for it to be closed.",
      inputSchema: {
        project: projectName,
        layers: z.array(layer).min(1).max(200),
        at_bottom: z.boolean().default(false).describe("Under the project's other layers"),
      },
      annotations: ADDS,
    },
    async ({ project: name, layers, at_bottom }) => {
      const [index, scenes] = await Promise.all([loadIndex(), loadScenes()]);
      const added = await changeProject(name, (project) => {
        const built = layers.map((l) => buildLayer(l, project, index, scenes));
        if (at_bottom) project.layers.unshift(...built);
        else project.layers.push(...built);
        return built.map((l, i) => ({
          id: l.id,
          target: layers[i].target,
          clips: l.clips.length,
        }));
      });
      return text({ added });
    },
  );

  server.registerTool(
    "add_clips",
    {
      description: "Adds clips to a layer a project already has.",
      inputSchema: {
        project: projectName,
        layer: z.string().describe("Its ID"),
        clips: z.array(clip).min(1).max(2000),
      },
      annotations: ADDS,
    },
    async ({ project: name, layer: id, clips }) => {
      const scenes = await loadScenes();
      const added = await changeProject(name, (project) => {
        const found = project.layers.find((l) => l.id === id);
        if (!found) throw new Error(`${name} has no layer ${id}`);
        const built = clips.flatMap((c) => buildClips(c, project, scenes));
        found.clips = [...found.clips, ...built].sort((a, b) => a.start_frame - b.start_frame);
        return built.length;
      });
      return text({ added });
    },
  );

  server.registerTool(
    "change_clips",
    {
      description:
        "Changes clips: when they are, their effect or its settings. What isn't given stays as it was.",
      inputSchema: {
        project: projectName,
        changes: z
          .array(
            z
              .object({
                clip: z.string().describe("Its ID, from get_project"),
                start: seconds.optional(),
                end: seconds.optional(),
                effect: z.string().optional(),
                ...effectFields,
                speed,
                transition_in: transition.nullable().optional().describe("null for none"),
                transition_out: transition.nullable().optional().describe("null for none"),
              })
              .strict(),
          )
          .min(1)
          .max(2000),
      },
      annotations: CHANGES,
    },
    async ({ project: name, changes }) => {
      const scenes = await loadScenes();
      await changeProject(name, (project) => {
        for (const change of changes) {
          const found = project.layers.find((l) => l.clips.some((c) => c.id === change.clip));
          if (!found) throw new Error(`${name} has no clip ${change.clip}`);
          found.clips = found.clips
            .map((c) =>
              c.id === change.clip ? changeClip(c, change, project.step_time_ms, scenes) : c,
            )
            .sort((a, b) => a.start_frame - b.start_frame);
        }
      });
      return text({ changed: changes.length });
    },
  );

  server.registerTool(
    "change_layer",
    {
      description:
        "Changes how a layer's mixed, what it's on, or where it is among the layers.",
      inputSchema: {
        project: projectName,
        layer: z.string().describe("Its ID"),
        target: z.string().optional(),
        ...layerFields,
        position: z.number().int().min(0).optional().describe("0 is the bottom layer"),
      },
      annotations: CHANGES,
    },
    async ({
      project: name,
      layer: id,
      target,
      blend_mode,
      opacity,
      group_as_one,
      position,
    }) => {
      const index = await loadIndex();
      await changeProject(name, (project) => {
        const found = project.layers.find((l) => l.id === id);
        if (!found) throw new Error(`${name} has no layer ${id}`);
        if (target !== undefined) found.target = findTarget(index, target);
        if (group_as_one !== undefined) {
          if (found.target.type !== "group") throw new Error("That layer isn't on a group");
          found.target.projection_mode = group_as_one ? "group" : "per_model";
        }
        if (blend_mode) found.blend_mode = blend_mode;
        if (opacity !== undefined) found.opacity = opacity;
        if (position !== undefined) {
          project.layers = project.layers.filter((l) => l !== found);
          project.layers.splice(position, 0, found);
        }
      });
      return text("Changed");
    },
  );

  server.registerTool(
    "remove_from_project",
    {
      description: "Removes layers, with their clips, or single clips from a project.",
      inputSchema: {
        project: projectName,
        layers: z.array(z.string()).default([]).describe("Their IDs"),
        clips: z.array(z.string()).default([]).describe("Their IDs"),
      },
      annotations: CHANGES,
    },
    async ({ project: name, layers, clips }) => {
      await changeProject(name, (project) => {
        const there = new Set(
          project.layers.flatMap((l) => [l.id, ...l.clips.map((c) => c.id)]),
        );
        const missing = [...layers, ...clips].filter((id) => !there.has(id));
        if (missing.length > 0) throw new Error(`${name} doesn't have ${missing.join(", ")}`);
        project.layers = project.layers.filter((l) => !layers.includes(l.id));
        for (const l of project.layers) l.clips = l.clips.filter((c) => !clips.includes(c.id));
      });
      return text("Removed");
    },
  );

  server.registerTool(
    "set_chapters",
    {
      description:
        "Splits a project into chapters, replacing any it has. Each is baked as its own sequence too, with a playlist of them, such as an intro and then a loop.",
      inputSchema: {
        project: projectName,
        chapters: z.array(
          z.object({
            name: z.string().trim().min(1),
            start: seconds,
            repeat: z.boolean().default(false).describe("Plays until it's stopped"),
            times: z.number().int().min(1).max(1000).optional(),
          }),
        ),
      },
      annotations: CHANGES,
    },
    async ({ project: name, chapters }) => {
      await changeProject(name, (project) => {
        const end = totalFrames(project);
        project.markers = chapters.map(({ name: title, start, repeat, times }) => {
          const frame = Math.round((start * 1000) / project.step_time_ms);
          if (frame >= end) throw new Error(`${title} starts after the project's end`);
          return { id: newId(), name: title, frame, repeat, times };
        });
      });
      return text("Set");
    },
  );

  server.registerTool(
    "set_lyrics",
    {
      description:
        "Adds a singer's words to a project, or replaces them, for faces to sing. Faces themselves are added in the web app. Give lines, corrected from find_lyrics or hear_lyrics, or heard_in to use what hear_lyrics heard as it is, with the time of every word.",
      inputSchema: {
        project: projectName,
        name: z.string().trim().min(1).default("Lyrics").describe("The singer or track"),
        lines: z
          .array(
            z
              .object({
                text: z.string(),
                start: seconds,
                end: seconds,
                words: z
                  .array(z.object({ text: z.string(), start: seconds, end: seconds }))
                  .optional()
                  .describe("If each word's time is known. They're spread evenly if not."),
              })
              .strict(),
          )
          .min(1)
          .optional(),
        heard_in: z
          .object({ file: z.string(), language: z.string().max(20).optional() })
          .optional()
          .describe("What was given to hear_lyrics"),
        sounds_like: z
          .record(z.string(), z.string())
          .default({})
          .describe('For words the dictionary doesn\'t know: {"chilli": "chilly"}'),
      },
      annotations: CHANGES,
    },
    async ({ project: name, name: singer, lines, heard_in, sounds_like }) => {
      if (!lines === !heard_in) throw new Error("Give either lines or heard_in");
      let sung = lines;
      if (heard_in) {
        const { file, language } = heard_in;
        const heard = await patiently(`words ${language} ${file}`, () =>
          transcribe(file, language),
        );
        if ("still_working" in heard) return text(heard);
        if (!heard.result) throw new Error(heard.problems.join("\n") || "Nothing was heard");
        sung = heard.result;
      }
      const dictionary = await loadDictionary();
      const unknown = await changeProject(name, (project) => {
        const made = lyricsTrack(
          singer,
          sung ?? [],
          project.step_time_ms,
          dictionary,
          sounds_like,
        );
        const old = project.lyrics.findIndex((t) => t.name === singer);
        if (old < 0) project.lyrics.push(made.track);
        // Faces follow it by its ID
        else project.lyrics[old] = { ...made.track, id: project.lyrics[old].id };
        return made.unknown;
      });
      return text({
        lines: sung?.length,
        words_the_dictionary_doesnt_know: unknown.length ? unknown : undefined,
      });
    },
  );

  server.registerTool(
    "preview",
    {
      description:
        "Shows what a project looks like: `times` for pictures of the show at those moments, in reading order, or `timeline` for a stretch of time from left to right, with a band for each model in the layout's order and ticks at the beats. Dim grey dots are lights that are off.",
      inputSchema: {
        project: projectName,
        times: z.array(seconds).min(1).max(9).optional(),
        timeline: z
          .object({ start: seconds, end: seconds })
          .optional()
          .describe("Up to a minute shows the most"),
        camera: z.string().optional().describe("For pictures. From the front if not given."),
      },
      annotations: READS,
    },
    async ({ project: name, times, timeline, camera }) => {
      if (!times === !timeline) throw new Error("Give either times or timeline");
      const [project, index, scenes] = await Promise.all([
        loadProject(name),
        loadIndex(),
        loadScenes(),
      ]);
      if (index.nodes.length === 0) throw new Error("The layout has no lights yet");
      const scene = scenes.find((s) => s.name === camera);
      if (camera !== undefined && !scene) throw new Error(`There's no camera called ${camera}`);
      const draw = await frameDrawer(project, index);
      const last = totalFrames(project) - 1;
      const at = (s: number) => Math.min(last, Math.round((s * 1000) / project.step_time_ms));

      let canvas;
      let about: string;
      if (times) {
        canvas = drawFrames(
          index,
          times.map((t) => draw(at(t))),
          scene,
        );
        about = `At ${times.join(", ")} s, left to right and then down`;
      } else {
        const first = at(timeline!.start);
        const count = at(timeline!.end) - first + 1;
        if (count < 2) throw new Error("The timeline should end after it starts");
        // Fewer for a big show, which takes longer to draw
        const most = index.nodes.length > 5000 ? 200 : 600;
        const columns = Math.min(most, count);
        const frames = function* () {
          for (let i = 0; i < columns; i++) {
            yield draw(first + Math.round((i * (count - 1)) / (columns - 1)));
          }
        };
        const audio = project.audio_clips[0];
        const ticks: number[] = [];
        if (audio) {
          const { song } = await studySong(audio.file, false);
          const from = (audio.start_frame * project.step_time_ms) / 1000;
          for (const beat of song.beats) {
            const frame =
              ((beat - audio.source_offset_seconds + from) * 1000) / project.step_time_ms;
            const inside = (frame - first) / count;
            if (inside >= 0 && inside < 1) ticks.push(inside);
          }
        }
        canvas = drawTimeline(index, frames(), { count: columns, ticks });
        const names = [...index.models.values()]
          .filter((m) => m.nodes.length > 0)
          .map((m) => m.model.name);
        about = `From ${timeline!.start} to ${timeline!.end} s. Bands from the top: ${names.join(", ")}`;
      }
      return {
        content: [
          { type: "text", text: about },
          {
            type: "image",
            data: encodePng(canvas).toString("base64"),
            mimeType: "image/png",
          },
        ],
      };
    },
  );

  // --- Finishing

  server.registerTool(
    "bake_project",
    {
      description:
        "Turns a project into a sequence that can be played, called after it, and one for each chapter. Baking again replaces them. A long show can take minutes.",
      inputSchema: { project: projectName },
      annotations: CHANGES,
    },
    async ({ project }) => text(await patiently(`bake ${project}`, () => bake(project))),
  );

  server.registerTool(
    "create_playlist",
    {
      description: "Makes a playlist of sequences, played in order.",
      inputSchema: {
        name: z.string().trim().min(1),
        description: z.string().default(""),
        sequences: z.array(z.string()).min(1),
        repeat: z.boolean().default(false).describe("Plays until it's stopped"),
      },
      annotations: ADDS,
    },
    async ({ name, description, sequences, repeat }) => {
      const there = read(await listSequences(), "list the sequences").map((s) => s.name);
      const missing = sequences.filter((s) => !there.includes(s));
      if (missing.length > 0) throw new Error(`There's no sequence ${missing.join(" or ")}`);
      const entries = sequences.map((sequence) => ({
        sequence,
        enabled: true,
        play_once: true,
        times: 1,
      }));
      const made = await newPlaylist({
        body: { name, description, repeat, loop_count: 1, entries },
      });
      read(made, `make the playlist ${name}`);
      return text({ created: name });
    },
  );

  const date = z.iso.date();
  const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "should be like 17:30");
  const DAYS = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ] as const;

  server.registerTool(
    "create_schedule",
    {
      description:
        "Makes a schedule for a playlist. It's turned off, for the person to turn on, as LEDPlayr plays schedules by itself.",
      inputSchema: {
        name: z.string().trim().min(1),
        playlist: z.string(),
        start_date: date,
        end_date: date,
        start_time: time,
        end_time: time,
        days: z
          .array(z.enum(DAYS))
          .min(1)
          .default([...DAYS]),
      },
      annotations: ADDS,
    },
    async ({ name, playlist, days, ...when }) => {
      const found = read(await listPlaylistsNumbered(), "list the playlists").find(
        (p) => p.name === playlist,
      );
      if (!found) throw new Error(`There's no playlist called ${playlist}`);
      const on = Object.fromEntries(DAYS.map((day) => [day, days.includes(day)])) as Record<
        (typeof DAYS)[number],
        boolean
      >;
      const made = await newSchedule({
        body: { name, playlist_id: found.id, enabled: false, ...when, ...on },
      });
      read(made, `make the schedule ${name}`);
      return text({ created: name, enabled: false });
    },
  );

  return server;
}
