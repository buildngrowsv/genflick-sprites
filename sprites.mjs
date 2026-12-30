import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  detectAlphaIslands, exportAtlasMetadata, packSpriteRects, quantizePixelGrid,
} from "./src/sprite-pixel-math.ts";
import { readImage, encodePng } from "./image.mjs";

function crop(sheet, island) {
  const rgba = Buffer.alloc(island.w * island.h * 4);
  for (let y = 0; y < island.h; y++) {
    const start = ((island.y + y) * sheet.width + island.x) * 4;
    sheet.rgba.copy(rgba, y * island.w * 4, start, start + island.w * 4);
  }
  return { width: island.w, height: island.h, rgba };
}

function pack(sheet, islands) {
  const frames = islands.map((item, index) => ({
    id: "frame-" + index, width: item.w, height: item.h,
  }));
  const atlas = packSpriteRects(frames, { maxWidth: 4096, extrude: 0, padding: 2 });
  if (atlas.unplaced.length || atlas.atlasHeight > 4096) throw new Error("The sprites exceed a single 4096-pixel atlas.");
  const rgba = Buffer.alloc(atlas.atlasWidth * atlas.atlasHeight * 4);
  const byId = new Map(frames.map((frame, index) => [frame.id, islands[index]]));
  for (const frame of atlas.frames) {
    const source = crop(sheet, byId.get(frame.id));
    for (let y = 0; y < frame.h; y++) {
      const from = y * frame.w * 4;
      const to = ((frame.y + y) * atlas.atlasWidth + frame.x) * 4;
      source.rgba.copy(rgba, to, from, from + frame.w * 4);
    }
  }
  return [
    ["atlas.png", encodePng(atlas.atlasWidth, atlas.atlasHeight, rgba)],
    ["atlas.json", exportAtlasMetadata(atlas, "atlas.png", "phaser-4")],
  ];
}

function pixelate(sheet, paletteFile, width, height) {
  const colors = JSON.parse(readFileSync(paletteFile, "utf8"));
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > 256 ||
    colors.some(rgb => !Array.isArray(rgb) || rgb.length !== 3 ||
      rgb.some(value => !Number.isInteger(value) || value < 0 || value > 255))) {
    throw new Error("Supply a JSON array of 1 to 256 RGB triples with byte values.");
  }
  if (![width, height].every(value => Number.isInteger(value) && value >= 8 && value <= 512)) {
    throw new Error("Use integer dimensions from 8 to 512.");
  }
  const rgba = quantizePixelGrid(sheet.rgba, sheet.width, sheet.height, {
    targetWidth: width, targetHeight: height, palette: colors, ditherStrength: 0.4, addOutline: false,
  });
  return [["pixel.png", encodePng(width, height, rgba)]];
}

function run([command, input, directory, ...args]) {
  const pixel = command === "pixelate";
  if (!["pack", "slice", "pixelate"].includes(command) || !input || !directory || args.length !== (pixel ? 3 : 0)) {
    throw new Error([
      "node sprites.mjs pack sheet.png new-folder",
      "node sprites.mjs slice sheet.png new-folder",
      "node sprites.mjs pixelate image.png new-folder palette.json WIDTH HEIGHT",
    ].join("\n"));
  }
  const sheet = readImage(input);
  let output;
  if (pixel) {
    output = pixelate(sheet, args[0], Number(args[1]), Number(args[2]));
  } else {
    const islands = detectAlphaIslands(sheet.rgba, sheet.width, sheet.height);
    if (!islands.length) throw new Error("Choose a sheet with 1 to 256 separate visible sprites.");
    if (command === "pack") {
      output = pack(sheet, islands);
    } else {
      output = islands.map((item, index) => [
        "frame-" + index + ".png", encodePng(item.w, item.h, crop(sheet, item).rgba),
      ]);
    }
    output.push(["frames.json", JSON.stringify(islands, null, 2)]);
  }
  mkdirSync(directory);
  for (const [name, bytes] of output) writeFileSync(join(directory, name), bytes, { flag: "wx" });
  console.log(output.map(([name]) => name).join("\n"));
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
