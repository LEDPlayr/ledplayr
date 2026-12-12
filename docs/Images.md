# Pictures — Plan

## Background

The local Matrix, 32 × 32 lights, shows three kinds of picture in the xLights sequences:

- **A still picture:** Santa's face, in `start` and `coloured_house`.
- **A picture that changes in time with the song:** in `coloured_house`, Santa's mouth is
  one of a handful of shapes, changed about 30 times as he sings.
- **A video:** in the Bluey sequence, the show's opening titles, "MUM", "DAD" and the
  Bluey logo, with cuts and dissolves. There's a new picture on almost every frame: 185
  different ones in 25 seconds.

LEDPlayr can't show any of these yet, apart from by playing the imported sequence.

---

## The model

### A picture is frames

A picture is one or more frames, each shown for a time. A still picture has one frame, a
GIF or a video has many. Effects only ever see frames, so the same effect shows all three.

### Converted once, when it's uploaded

Pictures, GIFs and videos are decoded in the browser when they're uploaded, and kept as
frames no bigger than 256 × 256. That's far more than any prop needs: the Matrix is 32 ×
32, and the whole house has about 2,000 lights. Then:

- Baking never decodes a video, so it's fast, and works the same in every browser.
- The server doesn't need to understand video formats, or have any video tools installed.

The frames are kept as images with the frames side by side, and a small file saying how
long each is shown. The original file is kept as well, so a picture can be converted again
later, such as at a bigger size, without uploading it again.

A long video has a lot of frames, and baking holds them all at once. So videos are taken
at no more than 25 frames a second, and a video with more than about 1,000 frames is kept
smaller than 256 × 256. A three-minute video is still about 120 × 120, which is more than
the Matrix needs.

### Seen straight on

Like other 2D effects, a picture is drawn across the view through a camera. Pictures add
a new choice of camera, **Straight on**, which looks at the lights from in front of the
flat surface they're closest to, with up kept up. For a matrix this puts every light on
its own pixel, whatever camera views the house. It's the default for pictures, and any 2D
effect can use it.

### Fitting

A picture is scaled down smoothly, averaging the pixels each light covers, so a photo
looks right on 32 × 32 lights rather than speckled. It can:

- **Fit:** all of it shows, with the background around it if its shape differs
- **Fill:** it covers every light, and the edges are cut off
- **Stretch:** it covers every light exactly, out of shape if need be

A picture whose size matches the lights exactly, such as a 32 × 32 one on the Matrix,
shows each pixel on its own light, unchanged.

---

## Guiding principles

- **Pure functions of time**, like every effect. Any frame can be drawn by itself.
- **Every existing project bakes the same.** Pictures only add things.
- **Check against the real sequences.** Each milestone is checked by rebuilding what the
  Matrix shows in an xLights sequence, frame by frame.
- **Nothing needs installing on the Pi.**

---

## Milestone 1 — Keeping pictures

**Goal:** Pictures, GIFs and videos can be uploaded, listed and deleted.

**Status:** Done. Pictures are kept in `pictures/`, a folder each, and replaced whole so
one is never seen half-written. The browser converts them with its own decoders:
`ImageDecoder` for GIFs, animated WebP and APNG, and a `<video>` for videos, which it
steps through at 25 frames a second. Frames are kept in PNGs of up to 4096 × 4096 pixels.
A 32 × 32 PNG comes back with exactly its pixels, a 4-frame GIF keeps its frames and
timings, and a 2-second WebM became 49 frames. The Pictures page plays each one, and can
convert it again at another size from the original.

### Tasks
1. Convert uploads in the browser to frames, at most 256 × 256: PNG, JPEG, GIF, WebP and
   APNG pictures, and MP4 and WebM videos.
2. Store them on the server in their own folder, with endpoints to list, fetch and delete
   them.
3. A **Pictures** page, under Display, showing each one moving, with its size, frame count
   and length. The original can be downloaded, or converted again at another size.
4. Add pictures to what `docs/Sync.md` syncs.

### Success criteria
- A still picture, a GIF and a video can each be uploaded, seen moving on the page, and
  deleted.
- A 32 × 32 PNG comes back with exactly the same pixels.

---

## Milestone 2 — Picture effect

**Goal:** A still picture on any prop.

**Status:** Done. Santa's face as a 32 × 32 PNG bakes to exactly the original Matrix
lights, and so does the same face enlarged to 512 × 512, because each light averages the
square of pixels it covers. Straight on finds the surface the lights are closest to, and
any 2D effect can use it. It's kept in a clip as `straight_on`, not as a camera's name,
because any name could belong to a real camera. Across the whole house from the Front
camera, Santa's hat is along the top and his face below it. A picture that's still
loading shows the background, so the preview fills in when it arrives. Pictures already
play their frames on a loop; Milestone 3 adds the choices.

### Tasks
1. Add **Picture**, in a new *Pictures* group, across the view.
2. Add the **Straight on** camera.
3. Fit, fill or stretch; a background that can be clear; and an offset, to move the
   picture across the lights.
4. Choose and upload pictures from the clip form, as well as from the Pictures page.

### Success criteria
- Santa's face, saved from `coloured_house` as a 32 × 32 PNG and shown on the Matrix,
  bakes to exactly the original lights.
- The same face, enlarged to 512 × 512 first, bakes to within a few levels of them.
- A picture across the whole house looks like the picture from the house's camera.

---

## Milestone 3 — Moving pictures

**Goal:** GIFs and videos, and pictures that move.

**Status:** Done. At the end, a picture can start again, stay on its last frame, or show the
background. It scrolls at any angle, and can repeat side by side so it never runs out.
Checked against the Matrix in the xLights sequences, frame by frame:

- The Bluey titles as an animated PNG: all 500 frames exact.
- As a GIF: 469 of 500 exact. The other 31 have more than the 256 colours a GIF frame can
  hold, so they can't be.
- As a WebM recorded in the browser from the titles: all within a few levels, apart from
  34 frames at cuts, where a video at 25 frames a second can't change on the same 50 ms
  steps as the sequence.
- Santa singing in `coloured_house`, as his face on one layer and a clip for each mouth
  shape on the layer above, the mouths clear apart from where they differ: all 320 frames
  exact.

### Tasks
1. Play a picture's frames at their own times, faster or slower with the clip's speed,
   once or on a loop.
2. Scroll a picture across the lights, in any direction.

### Success criteria
- The Bluey titles, saved from the Bluey sequence as a GIF and shown on the Matrix, bake
  to exactly the original lights.
- The same titles as a WebM video bake to within a few levels of them.
- Santa singing in `coloured_house` can be rebuilt from his face and mouth shapes, using
  one clip for each mouth shape.

---

## Not in this plan

- **Text.** It needs fonts to be chosen, and is its own plan.
- **Lip sync,** where a face's mouth follows the words of a song by itself, as xLights'
  Faces effect does. Milestone 3 does it by hand, with clips. It's in `docs/Backlog.md`.
- **Converting xLights' Pictures effects** when importing a show.
- **Video with sound.** Videos are pictures only; audio clips stay separate.
