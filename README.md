# LEDPlayr

![LEDPlayr Logo](web/static/logo.png)

LEDPlayr is a lightweight sequencer, player and scheduler for LED light shows

See the [documentation](docs/README.md) for setting up a show, troubleshooting, and how LEDPlayr works inside.

## What is supported?
* A built-in sequence editor, which also works on phones
	* 1D, 2D and 3D effects, including effects that react to audio
	* Works on whole models, parts of models and groups of models
	* Pictures and animated GIFs, projected onto the lights from a camera
	* Lip sync: lyrics on the timeline, turned into mouth shapes, and a Face effect that sings them
* Creating models from shapes, or drawing them on squared paper in layers, and arranging them in 3D
	* With 3D meshes, such as a scan of your house, behind them. See [Meshes](#meshes)
* Moving an existing show over from xLights
	* See [Moving from xLights](#moving-from-xlights)
	* Lyrics can be imported from an xLights sequence, and xLights' faces uploaded as pictures
* Playing audio alongside sequences, including through Bluetooth speakers
* Controllers that support DDP, such as WLED
* Playlists with multiple sequences
* Scheduling of sequences
	* By date, day of the week, and time period
* Playing a sequence or playlist from the WebUI, or from buttons
	* By serial, such as through a radio receiver, or over HTTP. See the [button protocol](docs/internals/ButtonProtocol.md)
* Syncing the layout, sequences, playlists, schedules, pictures and the rest between LEDPlayrs
* Display of logs in the WebUI
* Dark mode
* Ability to test models
    * A combination of static and moving patterns can be used to test models

## What isn't supported?
* Uploading directly from xLights. LEDPlayr used to appear as an FPP instance, but no longer does
* Playing video

## But FPP exists!
It does and it has a LOT more features. LEDPlayr was born out of my frustration downloading a near 800MB docker image onto a storage and memory constrained RaspberryPi 3B and also my desire to learn rust. Those may not be particularly good reasons but we are where we are and I learnt a lot along the way 😀 Hopefully someone else finds use in my efforts.

## (Somewhat) Planned Features
Most of what I need is included. Below is a list of what I may include if I find time / have the need for it.

* Docker images
* Webcam streaming to the UI to make testing LED placement easier

## Moving from xLights
LEDPlayr has its own layout, rather than using the files xLights uploads to FPP. To bring a show over from xLights, run `ledplayr-import`, which pretends to be an FPP player:

```bash
cargo build --release -p ledplayr-import
sudo target/release/ledplayr-import xlights --scale 0.15 --server http://localhost:3000
```

In xLights, open FPP Connect and upload to `ledplayr-import`, including the models and outputs. If it isn't listed, add the computer's address by hand. Press Enter when xLights has finished. Nothing changes in LEDPlayr until you've seen a summary of what was sent and said yes. If LEDPlayr already has a layout, you can add to it or replace it.

xLights only uploads to port 80, which is why it needs `sudo`. Everything xLights sent is kept in a new directory, and `--from` imports it again without xLights. `--scale` is the same as below, and the summary shows how big the show is so it can be checked.

If you used an earlier version of LEDPlayr, convert your existing data with `ledplayr-import`. Stop LEDPlayr first.

```bash
cargo run --release -p ledplayr-import -- convert \
    --database /usr/local/share/ledplayr/db.sqlite \
    --storage /usr/local/share/ledplayr/storage \
    --output /usr/local/share/ledplayr/converted \
    --scale 0.15
```

This writes a converted copy and doesn't change the original. Check the summary, then point `database_url` and `storage` in your configuration at the copy.

`--scale` is the size of one unit of the old 3D view in metres, which depends on how your layout was drawn. To work it out, divide the real size of one of your props by its size in the old view.

## Meshes
A mesh, such as a 3D scan of your house, sits behind your models in the layout and the sequence editor. Add one under Meshes on the Layout page. It must be glTF (`.glb` or `.gltf`), which most scanning apps and 3D tools can export.

Scans are often very large, so compress one before adding it:

```bash
pnpx @gltf-transform/cli optimize house.glb house-small.glb --compress draco --texture-compress webp
```

This took a scan from 138 MB to 4 MB without a visible difference. If the colours come out lighter or darker than before, change the mesh's gamma on the Layout page.

## How to run
Create the required configuration files and directories. None of the directories have fixed values but below are recommended paths and a sample `systemd` unit file.

### Download
Download the pre-built binary from Github releases. Currently available builds for x86_64 and aarch64. Save the file to `/usr/local/bin/ledplayr` and make it executable.

### Configuration
`/usr/local/etc/ledplayr.toml`
```toml
database_url = "/usr/local/share/ledplayr/db.sqlite" # Required
storage = "/usr/local/share/ledplayr/storage" # Required

[scheduler]
auto_start = true # Optional, defaults to true

[web]
bind = "0.0.0.0" # Optional, defaults to "0.0.0.0"
port = 80 # Optional, defaults to 3000

[log] # Optional, defaults to no file logging
directory = "/usr/local/share/ledplayr/storage" # Required
prefix = "ledplay." # Optional, defaults to ""
period = "hour" # Optional, log rotate period - defaults to never
                # options are "minute", "hour", "day", "never"
max_files = 3 # Optional, default is unlimited

[audio] # Optional
default_device = "Speakers" # Optional. Choosing one on the Settings page lasts until LEDPlayr restarts

[[receivers]] # Optional, one for each serial port that buttons are heard through
name = "Garden" # Required, shown on the Buttons page, where buttons are added to it
device = "/dev/serial/by-id/usb-..." # Required
baudrate = 9600 # Optional, defaults to 9600
```

### Systemd
`/etc/default/ledplayr`
```env
CONFIG=/usr/local/etc/ledplayr.toml
RUST_LOG=info
```

`/usr/lib/systemd/system/ledplayr.service`
```systemd
[Unit]
Description=LEDplayr - Christmas light sequencer
After=network.target

[Service]
EnvironmentFile=-/etc/default/ledplayr
ExecStart=/usr/local/bin/ledplayr
KillMode=process
Restart=on-failure
RestartPreventExitStatus=255

[Install]
WantedBy=multi-user.target
```

You can then start ledplayr

```bash
sudo systemctl daemon-reload
sudo systemctl enable ledplayr
sudo systemctl start ledplayr
```

## How to build
LEDPlayr uses Rust for the backend and Svelte/Typescript for the frontend. Both apps are included in this repo and can be built as follows. Ensure that you have up to date Rust and Typescript toolchains available to continue.

```bash
cd web
pnpm install
pnpm run build
cd ..
cargo build
```

The Rust build bundles the built web app into a single binary so it is essential to build the web interface ahead of time.

## Development
 When developing it is possible to use the vite proxy and two sessions.

```bash
# Terminal 1
CONFIG=config.toml cargo run --bin ledplayr
```

```bash
# Terminal 2
cd web
PROXY=http://127.0.0.1:3000 pnpm run dev
```

### OpenAPI
The rust application is capable of generating an `openapi.json` file which can then be used by Typescript to generate a client for the frontend. If you update any of the `axum` endpoints then it is essential to rebuild the OpenAPI client.

```bash
cargo run --bin gen_openapi
cd web
pnpm run openapi
cd ..
```
