# Installing

LEDPlayr is one program. The web interface is built into it, so there's nothing else to
install or serve. It runs on Linux, and releases are built for x86_64 and aarch64, which
covers most PCs and a Raspberry Pi 3 or later running a 64-bit OS.

## Downloading

Download the build for your machine from the
[releases](https://github.com/LEDPlayr/ledplayr/releases), save it as
`/usr/local/bin/ledplayr`, and make it executable:

```bash
sudo install -m 755 ledplayr.aarch64 /usr/local/bin/ledplayr
```

To build it yourself, see "How to build" in the [README](../../README.md).

## Configuration

LEDPlayr reads a TOML file. It can be anywhere if the `CONFIG` environment variable names
it:

```bash
CONFIG=/usr/local/etc/ledplayr.toml ledplayr
```

Without `CONFIG`, LEDPlayr uses the first of these that exists:

1. `~/.config/ledplayr/config.toml`, or `$XDG_CONFIG_HOME/ledplayr/config.toml` if that's set
2. `/etc/xdg/ledplayr/config.toml`, or `ledplayr/config.toml` in each of `$XDG_CONFIG_DIRS`
   if that's set

Only `database_url` and `storage` are required. Everything else has a sensible default.

```toml
# The SQLite database. It's created if it isn't there.
database_url = "/usr/local/share/ledplayr/db.sqlite"
# Where files are kept: sequences, audio, pictures, meshes, projects and the layout.
# It's created if it isn't there.
storage = "/usr/local/share/ledplayr/storage"

[scheduler]
# Start following the schedules as soon as LEDPlayr starts. Defaults to true.
auto_start = true

[web]
# The address to listen on. Defaults to "0.0.0.0", every network. "127.0.0.1" lets
# only this machine in, which stops other LEDPlayrs syncing with it.
bind = "0.0.0.0"
# Defaults to 3000.
port = 80
# Names LEDPlayr is reached by, other than its IP address, its hostname, localhost and
# .local names, such as a DNS name or a reverse proxy's. It refuses any other name.
# hosts = ["lights.example.com"]

[log]
# Also write the log to files here, which the Logs page shows. Without this section the
# log only goes to standard output.
directory = "/usr/local/share/ledplayr/storage"
prefix = "ledplayr." # Defaults to ""
period = "day"       # A new file each "minute", "hour", "day" or "never". Defaults to never.
max_files = 7        # Older files are deleted. Defaults to keeping them all.

# A serial port that buttons are heard through, such as a radio receiver. One section
# for each. See Buttons.
[[receivers]]
name = "Garden"                     # Shown on the Buttons page
device = "/dev/serial/by-id/usb-…"  # Use a /dev/serial/by-id path if there is one
baudrate = 9600                     # Defaults to 9600
```

How much is logged is set with the `RUST_LOG` environment variable, as `info` by default.
`RUST_LOG=debug` shows much more, such as the scheduler checking for shows.

## What's kept where

Everything LEDPlayr knows is in the database and the storage folder. To back it up, stop
LEDPlayr and copy both.

| Where | What |
|---|---|
| `storage/layout.json` | The layout: models, controllers and groups |
| `storage/sequences/` | Sequences, as `.fseq` files |
| `storage/media/` | Audio |
| `storage/meshes/` | Meshes, such as a scan of the house |
| `storage/projects/` | Sequence editor projects |
| `storage/pictures/` | Pictures, a folder each |
| The database | Sequences' details and audio, playlists, schedules, cameras, meshes' placement, buttons |

## Running it as a service

`/etc/default/ledplayr`:

```env
CONFIG=/usr/local/etc/ledplayr.toml
RUST_LOG=info
```

`/usr/lib/systemd/system/ledplayr.service`:

```systemd
[Unit]
Description=LEDPlayr - Christmas light sequencer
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

Then start it, and have it start when the machine does:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ledplayr
```

The web interface is then at `http://<the machine's address>:3000`, or whichever port
you chose. If something else is using that port, such as another LEDPlayr, LEDPlayr
stops as it starts, and says "Port 3000 is already in use".

## Permissions

What LEDPlayr needs depends on what you use:

- **Port 80,** or any port below 1024, needs root, or `CAP_NET_BIND_SERVICE`.
- **Setting the time and time zone** on the Settings page needs root, or
  `CAP_SYS_TIME`. Without it the page says so. Most machines set their own time from
  the network anyway.
- **Serial receivers** need permission to open the port. On most systems that means
  the user LEDPlayr runs as is in the `dialout` group.
- **Bluetooth** uses BlueZ, through D-Bus, so `bluetoothd` must be running.
- **Audio** plays through ALSA, so the user needs to be able to use the sound card,
  usually by being in the `audio` group.
- **Controllers** are sent to by DDP over UDP. LEDPlayr uses a local port for each
  controller, from 4048 up, so nothing else on the machine should use those.

## Upgrading

Stop LEDPlayr, back up the database and the storage folder, replace the program, and
start it again. Any changes the database needs are made when it starts.

Two LEDPlayrs can only sync if they're exactly the same version, so upgrade them
together. See [Syncing](Sync.md).
