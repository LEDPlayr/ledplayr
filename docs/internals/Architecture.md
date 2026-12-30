# Architecture

LEDPlayr is one Rust program with a web app built into it. The server keeps the data,
schedules shows and sends frames to controllers. The web app does everything visual:
editing the layout, drawing effects, and baking sequences.

That split is the main design decision. Effects, shapes and pictures exist only in the
browser, so there's one implementation of each, and the preview and the bake can't
disagree. The server never has to understand an effect: it receives finished frames and
plays them.

## The workspace

| Crate | What it is |
|---|---|
| `ledplayr` (`src/`) | The server |
| `crates/ledplayr-layout` | The layout's types, its checks, and how a controller's data is built from a frame. See [The layout model](Layout.md). |
| `crates/ledplayr-fseq` | Reads and writes FSEQ files |
| `crates/ledplayr-client` | LEDPlayr's API, over `ureq`, for the importer and sync |
| `crates/ledplayr-import` | `ledplayr-import`, which brings a show over from xLights |
| `web/` | The web app: SvelteKit, built as static files, with Three.js for 3D |

## The server

`src/bin/ledplayr.rs` reads the config named by `CONFIG`, or the one in the XDG config
directories, sets up logging, runs any database migrations, and starts four tasks:

| Task | |
|---|---|
| `router::run_server` | The web server: the API under `/api`, the web app for everything else, and the API docs at `/rapidoc` |
| `button::listen` | Opens each receiver's serial port, and keeps trying the ones that won't open. See [The button protocol](ButtonProtocol.md). |
| `player::controller` | Takes requests to play, test or stop, and passes them on, stopping what's running first |
| `player::start_scheduler` | Runs one thing at a time: the scheduler, a playlist, a sequence or a test. See [The player](Player.md). |

They share one `State`. The config never changes once the server's started, so it has no
lock. The database connection, the player's status (what's playing, and which
controllers couldn't be sent to), the buttons, and saving the layout each have a lock of
their own. Each lock is held only for a query or a change in memory, never while a file
is read or written or a frame is sent. Work that takes a while, such as baking or reading
a sequence, runs with `spawn_blocking`, so the threads that answer requests and play
shows keep going. All four
tasks stop together on Ctrl+C, SIGTERM, or one of them failing.

### Storage

Everything is in the SQLite database and the storage folder.

| Kept in | What |
|---|---|
| `storage/layout.json` | The layout, as one document |
| `storage/sequences/` | FSEQ files |
| `storage/media/` | Audio |
| `storage/meshes/` | glTF meshes |
| `storage/projects/` | Sequence editor projects, as JSON |
| `storage/pictures/<name>/` | A picture's frames, description and original. See [Pictures](Pictures.md). |

| Table | What |
|---|---|
| `sequences` | A sequence's details: its audio, the channel map it was baked with, the project it was baked from, and the project's and layout's fingerprints then |
| `channel_maps` | Channel maps, by a hash of what's in them, so sequences baked for the same layout share one |
| `variables` | Variables read from FSEQ headers |
| `playlists`, `playlists_sequences` | Playlists, and the sequences in each, in order |
| `schedules` | Schedules |
| `meshes` | Where each mesh is placed, and its gamma |
| `scenes` | Cameras |
| `buttons` | Buttons, their keys, what they do, and what they last reported |

The layout is one file, not tables, because models and wiring are only ever right
together. It's saved whole, and its `revision` goes up each time. A save that names an
older revision than the one stored is refused, so two tabs can't overwrite each other.

Projects are stored as the editor sends them. The server only reads the few fields it
needs, such as which audio, pictures and cameras a project uses, for sync. Shapes are the
same: the server keeps a model's `shape` without looking inside it.

### The API

Every endpoint is described with `utoipa`, and the OpenAPI document is generated from
the code:

```bash
cargo run --bin gen_openapi
cd web && pnpm run openapi
```

The second step generates the web app's typed client, in `web/src/lib/client`. The web
app only talks to the server through it, so a change to the API that the app doesn't
follow fails to type-check.

The routes are listed in `api_routes`, in `src/web/router.rs`. A test there sends every
method to every route and fails if what's routed and what's documented differ.

Paths follow one scheme:

| Request | Does |
|---|---|
| `GET /api/<things>` | Lists them, with their details, such as `/api/playlists` |
| `POST /api/<thing>` | Creates one, refusing a name that's taken with 409 |
| `GET /api/<thing>/{name}` | Reads one |
| `PUT /api/<thing>/{name}` | Saves one, creating it if it isn't there. Sync copies this way. |
| `DELETE /api/<thing>/{name}` | Deletes one, with 404 if it wasn't there |
| `POST /api/<thing>/{name}/<action>` | Does something to one, such as `/api/playlist/{name}/detach` |
| `GET` or `PUT /api/config/<setting>` | Reads or changes a setting of the machine, such as `/api/config/time` |

Media is one word for one or many: `/api/media` lists it, and `/api/media/{name}` is one
file.

The API is designed for LEDPlayr's own web app. It's also what the importer and another
LEDPlayr use, so nothing has a back door: an import or a sync goes through the same
checks as a save in the browser.

## The web app

The web app is a SvelteKit app with the static adapter, so it's plain files, built into
the server's binary and served by it. There's no separate web server, and no server-side
rendering.

| Where | What |
|---|---|
| `web/src/routes/` | A folder for each page |
| `web/src/lib/` | Everything the pages share, with tests beside each file |
| `web/src/lib/shapes/` | Shapes, and making them into lights. See [The layout model](Layout.md). |
| `web/src/lib/effects*.ts` and friends | Effects, and the compositor. See [The sequence editor](SequenceEditor.md). |
| `web/src/lib/components/` | Svelte components, including the 3D views |
| `web/src/mcp/` | The MCP server, a program of its own that runs in Node. See [The MCP server](MCP.md). |
| `web/static/` | Files served as they are, such as the pronouncing dictionary |

What the browser remembers for the person, such as the theme, Snap and the ruler's units, is
declared once in `web/src/lib/prefs.svelte.ts`, each a `Pref` kept in `localStorage` under a
`ledplayr.<area>.<name>` key. A value that's damaged or from an older version reads as the
default, and a renamed key carries its old value over. Copied clips aren't preferences:
`clipEdit.ts` keeps them.

Anything that can be a pure function is one, in a `.ts` file with tests, and the Svelte
components stay thin around them. Effects especially: each is a function of the time and
the lights, so any frame can be drawn without drawing the ones before it.

## The importer

`ledplayr-import xlights` appears on the network as an FPP player (`network.rs`), so
xLights' FPP Connect can find it and upload to it. It keeps every request it gets
(`collect.rs`), so an upload can be imported again later with `--from`. `convert.rs`
turns xLights' models, controllers and groups into a layout, without touching the disk
or the network, and `merge.rs` puts it together with the layout LEDPlayr already has.
Then it uploads the layout, sequences and audio through LEDPlayr's API.

Sequences come over as they are, with the layout's `imported_channel_map` saying where
each model is in their frames. See [The layout model](Layout.md).
