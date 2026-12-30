# Genflick sprite tools

Slice sprite sheets, pack atlases, reduce images to a palette, and prepare collision data, tile masks, nine-slice panels and bitmap font metadata.

## Run locally

Use Node 24.12+ in the 24.x series. Node reads TypeScript directly. The demo uses synthetic pixels and needs no packages, network or account.

```sh
node demo.mjs
```

Look for two islands, two packed frames, a 128-pixel grid, a collider, an interior tile mask of 255, 47 tile definitions, nine panel patches and a 64-sample glyph distance field.

## Use your own art

Install FFmpeg and ffprobe on your PATH for the image commands. Use PNG files with transparent gaps between sprites. Each command creates a new output folder and rejects an existing destination.

```sh
node sprites.mjs slice sheet.png individual
node sprites.mjs pack sheet.png packed
node sprites.mjs pixelate sheet.png reduced palette.json 64 32
```

- **Slice** writes numbered PNGs and `frames.json` with source rectangles and centers of mass. The default detector groups pixels connected even at corners, discards islands smaller than six pixels and accepts up to 256 islands.
- **Pack** writes `atlas.png`, Phaser-format `atlas.json` and `frames.json`. Frame IDs refer to the source island order. The packer sorts by size and adds two pixels of padding.
- **Pixelate** writes `pixel.png` from a PNG or JPEG. Use 8–512 pixels per output dimension. Supply 1–256 RGB triples in JSON, as shown in `palette.json`.

Input dimensions are limited to 4096 pixels on either axis. A single packed atlas must also fit within 4096 × 4096. For a sheet with touching sprites, use `generateUniformGridSlices` in the library with the known row and column counts.

## Use the library

Import the individual functions from `src/sprite-pixel-math.ts`. The demo shows how to construct a collision shape, compute an autotile mask, lay out a panel and export a bitmap font record. The JSON exporters produce engine-specific data. Check the target engine's expected format before importing.

## Source and dependencies

The library uses Genflick's sprite operations with a caller-supplied palette. The included example palette is original to this package. The distance transform credits Felzenszwalb and Huttenlocher in the source. FFmpeg is a separate executable under its own [license terms](https://ffmpeg.org/legal.html).
