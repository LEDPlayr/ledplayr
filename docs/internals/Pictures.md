# Pictures

Pictures, GIFs and videos are all kept the same way: as frames, each shown for a time. A
still picture has one frame. Effects only ever see frames, so one effect shows all three.

## Converting, once

Pictures are converted in the browser when they're uploaded (`web/src/lib/pictures.ts`),
using its own decoders:

- **Still pictures:** `createImageBitmap`.
- **GIFs, animated WebP and APNG:** `ImageDecoder`, which gives each frame and how long
  it shows.
- **Videos:** a `<video>` element, stepped through at 25 frames a second.

Each frame is made smaller to fit inside the chosen size, 256 × 256 unless asked
otherwise, and never bigger than 1024 × 1024. Frames are never made bigger than the
original. All the frames of a picture together are kept to about a thousand 256 × 256
frames' worth of pixels, so a long video is kept smaller: a three-minute video comes out
at about 120 × 120. That's still more than most props have lights, and it means baking
never runs out of memory.

Converting once means:

- Baking never decodes a video, so it's quick, and the same in every browser.
- The server needs no image or video libraries, and nothing installed on the Pi.

The original is kept too, so a picture can be converted again at another size without
uploading it again.

## Storing

Each picture is a folder in `storage/pictures/`, named after the picture
(`src/pictures.rs`):

| File | |
|---|---|
| `picture.json` | What the frames are |
| `frames-0.png`, `frames-1.png`, ... | The frames, side by side in sheets of up to 4096 × 4096, which every browser can make |
| `original.<ext>` | The file it was made from |

```rust
pub struct Picture {
    pub name: String,                     // the folder's
    pub width: u32,                       // of each frame
    pub height: u32,
    pub durations_ms: Vec<u32>,           // how long each frame shows
    pub frames_per_sheet: u32,
    pub columns: u32,                     // frames across each sheet
    pub original_name: String,
    pub original_width: u32,
    pub original_height: u32,
    pub frame_names: Option<Vec<String>>, // when it's made from several images
}
```

The browser sends every file at once, and the server checks they make a whole picture:
that the description makes sense, with frames no bigger than 1024 × 1024 and a name for
each frame if any have one, that every sheet it needs is there and no more, and that
there's one original. It doesn't decode the images. Then it
writes them to a new folder and swaps it in, so a picture is replaced whole and never seen
half-written.

### Several images as one picture

A picture can be made from several images, a frame each, such as a face with a frame for
each mouth shape. Each frame keeps the name of its image in `frame_names`, and the images
are kept together as the original, in a zip without compression (made with `fflate`), as they're
compressed already. So converting again, and downloading the original, still work. See
[Lip sync](LipSync.md).

## Drawing

The Picture effect (`pictureEffect.ts`) is a 2D effect, so each light has a place across
the view. It works out the cells the lights make: how many columns and rows there are,
counting lights in a line together, with each light in the middle of its own cell. Then
it places the picture over the cells:

- **Fit:** all of it shows, with the background around it.
- **Fill:** it covers every cell, and its edges are cut off.
- **Stretch:** it covers every cell exactly.

Each light shows the average of the part of the picture its cell covers. That's what
makes a photo look right on a few lights rather than speckled, and why a picture the same
size as a matrix shows each pixel on its own light, unchanged. Frames made smaller are
kept for each size they're drawn at, so it's only done once.

The frame shown comes from the time into the clip and `durations_ms`. At the end, it
starts again, stays on the last frame, or shows the background. An offset and a scroll
move it across the lights, and repeating it side by side fills in behind as it scrolls.

Pictures are fetched before a project is drawn (`loadProjectPictures`), so drawing never
waits. A picture that isn't there yet shows the background, and the preview fills in when
it arrives.
