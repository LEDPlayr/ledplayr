# Moving from xLights

LEDPlayr has its own layout and its own sequence editor, so it doesn't need xLights. But
a show built in xLights can be brought over once, and then carried on with in LEDPlayr.

## Importing a show

`ledplayr-import` pretends to be an FPP player, so xLights can upload to it with FPP
Connect, as it would to a real one. It then shows what was sent, and only changes
LEDPlayr once you've said yes.

```bash
cargo build --release -p ledplayr-import
sudo target/release/ledplayr-import xlights --scale 0.15 --server http://localhost:3000
```

Then, in xLights:

1. Open FPP Connect. `ledplayr-import` should be listed. If it isn't, add the address of
   the computer it's running on by hand.
2. Choose the sequences to send, and send the models and outputs too.
3. When xLights has finished, press Enter where `ledplayr-import` is running.

It lists the models, controllers, sequences and audio it was sent, anything it can't
import and why, and anything to check. If LEDPlayr already has a layout, you choose
whether to add to it or replace it. It says what replacing would remove before you
choose.

| Option | |
|---|---|
| `--scale` | Required: how many metres 100 of xLights' units are. See below. |
| `--server` | LEDPlayr's address. Defaults to `http://localhost:3000`. |
| `--port` | The port to listen on. xLights only uploads to 80, which is why it needs `sudo`. |
| `--keep` | A new folder to keep what xLights sent in. Without it, one is made. |
| `--from` | Import what was kept from an earlier upload, instead of waiting for xLights. |

Everything xLights sent is kept, so `--from` can import it again without xLights, such as
with a different `--scale`.

### The scale

xLights' layout has no real size, but LEDPlayr works in metres, so that effects that
move through space move at the right speed, and so a mesh of the house lines up. To
work out the scale, measure one of your props, and divide its real size by its size in
xLights' units, times 100. The summary says how big the whole show comes out, such as
"about 12.5 m wide, 6.1 m high and 3.0 m deep", so you can check. If it's wrong, run
again with `--from` and a different `--scale`.

### What comes over

- **Models,** with their lights where xLights had them, their strands and their
  submodels. They have no shape, as xLights' models aren't LEDPlayr's shapes, but the
  Layout page can recognise one from the lights, such as an arch or a matrix.
- **Controllers,** with their addresses and what's wired to each, in order.
- **Groups.**
- **Sequences,** as they are. LEDPlayr plays FSEQ version 2, compressed with zstd and not
  sparse. Others are converted, and the summary says which.
- **Audio** the sequences use.

Imported sequences play as they did. They can also be used in the sequence editor, as a
clip that shows what the lights did in that sequence. But they can't be baked again, so
if you change the layout, the lights you changed won't be right in them. Rebuilding them
in the editor fixes that.

## Lyrics and faces

xLights' singing faces come over separately:

- **Lyrics:** in the sequence editor, **Import lyrics** reads the timing tracks from an
  xLights sequence (`.xsq`) or an exported timing track (`.xtiming`). Their phrases,
  words and mouth shapes are kept as they are, so a song that's already been fitted
  doesn't need fitting again.
- **Faces:** on the Pictures page, upload all of a face's images at once and put them
  together as one picture. xLights' names, such as `Santa05_ai_eo.png`, say which mouth
  shape and eyes each is, so they work as they are.

Then a Face clip shows the face singing the lyrics. See [Sequences](Sequences.md).
