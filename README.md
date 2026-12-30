# LEDPlayr

![LEDPlayr Logo](web/static/logo.png)

LEDPlayr is a whole light show in one program. It has its own layout and its own sequence
editor, so a show can be built, played and looked after without xLights or FPP. A show made
in xLights can still be brought over, once, and carried on with in LEDPlayr.

It runs on anything from a Raspberry Pi to a laptop, and everything is done from its web
interface, on a computer or a phone.

- [Documentation](docs/README.md): setting up a show, troubleshooting, and how LEDPlayr works
  inside
- [Release notes](release_notes.md): what's new, and upgrading from 0.5
- [Website](https://ledplayr.github.io), with screenshots

## Highlights

- **A layout of your own.** Make models from shapes, or draw them on squared paper, arrange
  them in 3D in front of a scan of your house, and wire them to controllers as a list, with no
  channel numbers to work out.
- **A sequence editor.** Layers of effects on models, parts of models and groups, with audio,
  a live 3D preview, and baking in the browser. It works on a phone too.
- **27 effects,** from Twinkle and Chase to Fire, Fireworks and effects that follow the
  music, each running along the wire, across the view or through the space.
- **Pictures, GIFs and videos** on the lights, and **faces that sing** the words of a song.
- **Import from xLights,** with `ledplayr-import`, which xLights uploads to as if it were
  FPP. See [Moving from xLights](docs/guide/FromXLights.md).
- **Sync between LEDPlayrs,** so a show can be built on a laptop and played on a Raspberry Pi.
- **Buttons** that speak a [written-down protocol](docs/internals/ButtonProtocol.md), over
  serial or HTTP, and are set up in the web interface.
- **Shows built with an AI,** such as Claude, through an
  [MCP server](docs/guide/MCP.md) that can make layouts and sequences, look at what it's
  made, and bake it.
- **A Dashboard** that says what's playing, what's next, and what needs attention.
- **Playlists and schedules,** by date, day of the week and time, with audio through the
  chosen output, including Bluetooth speakers.

## What it doesn't do

- Controllers are sent to with DDP only, which most controllers that work with FPP or
  xLights understand, such as WLED. Controllers that only understand E1.31 or Art-Net won't
  work.
- It runs on Linux only, on x86_64 or aarch64.
- xLights can't upload to LEDPlayr directly. It used to appear as an FPP player, but no
  longer does: use `ledplayr-import` instead.
- Video files can't be played as media, such as to a screen. Videos can be shown on the
  lights, from the Pictures page.

## But FPP exists!

It does and it has a LOT more features. LEDPlayr was born out of my frustration downloading a near 800MB docker image onto a storage and memory constrained RaspberryPi 3B and also my desire to learn rust. Those may not be particularly good reasons but we are where we are and I learnt a lot along the way 😀 Hopefully someone else finds use in my efforts.

## How to run

Download the build for your machine from the
[releases](https://github.com/LEDPlayr/ledplayr/releases), and install it as
`/usr/local/bin/ledplayr`:

```bash
sudo install -m 755 ledplayr.aarch64 /usr/local/bin/ledplayr
```

Only two settings are required. Save them as `/usr/local/etc/ledplayr.toml`:

```toml
database_url = "/usr/local/share/ledplayr/db.sqlite"
storage = "/usr/local/share/ledplayr/storage"
```

Then run it, and open `http://<the machine's address>:3000`:

```bash
CONFIG=/usr/local/etc/ledplayr.toml ledplayr
```

[Installing](docs/guide/Installing.md) has every config option, running it as a service,
the permissions it needs, and upgrading.

## How to build

LEDPlayr uses Rust for the backend and SvelteKit and TypeScript for the frontend. You need
up-to-date Rust and Node.js toolchains, pnpm, and the development libraries for SQLite, ALSA
and D-Bus. `devenv.nix` provides all of these.

```bash
cd web
pnpm install
pnpm run build
cd ..
cargo build
```

The Rust build bundles the built web app into a single binary, so build the web app first.

## Development

When developing, use the Vite proxy and two terminals:

```bash
# Terminal 1
CONFIG=config.toml cargo run --bin ledplayr
```

```bash
# Terminal 2
cd web
PROXY=http://127.0.0.1:3000 pnpm run dev
```

### Tests

```bash
cargo test --workspace
cd web
pnpm run test
pnpm run check
pnpm run lint
```

### OpenAPI

The Rust application generates an `openapi.json` file, which TypeScript uses to generate a
client for the frontend. If you change any of the `axum` endpoints, rebuild the OpenAPI
client:

```bash
cargo run --bin gen_openapi
cd web
pnpm run openapi
cd ..
```

[Architecture](docs/internals/Architecture.md) explains how the server and the web app fit
together.
