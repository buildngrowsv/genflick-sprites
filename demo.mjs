import {
  computeCellAutotileMask, computeNineSlicePatches, computeSignedDistanceField, detectAlphaIslands,
  exportAtlasMetadata, exportAutotileMetadata, exportBmFontText, exportCollisionData, packSpriteRects,
  quantizePixelGrid,
} from "./src/sprite-pixel-math.ts";

const width = 32;
const height = 16;
const pixels = new Uint8ClampedArray(width * height * 4);
for (let y = 3; y < 11; y++) {
  for (const left of [3, 19]) {
    for (let x = left; x < left + 8; x++) {
      pixels.set([20, 160, 220, 255], (y * width + x) * 4);
    }
  }
}
const slices = detectAlphaIslands(pixels, width, height);
console.log("Islands", slices.length);
const atlas = packSpriteRects(slices.map(({ w, h }, i) => ({ id: "frame-" + i, width: w, height: h })));
console.log("Packed frames", Object.keys(JSON.parse(exportAtlasMetadata(atlas, "atlas.png", "phaser-4")).frames));
const pixelArt = quantizePixelGrid(pixels, width, height, {
  targetWidth: 16, targetHeight: 8, palette: [[12, 32, 44], [20, 160, 220]], ditherStrength: 0, addOutline: false,
});
console.log("Pixel grid", pixelArt.length / 4, "pixels");

const box = { id: "body", frameIndex: 0, shape: "rect", kind: "hurtbox", x: 1, y: 1, w: 6, h: 6 };
console.log("Collider", JSON.parse(exportCollisionData([box], 8, 8, "rapier2d")).colliders[0]);
const mask = computeCellAutotileMask(Array(9).fill(true), 3, 3, 1, 1, "blob-47");
console.log("Interior tile mask", mask, "Tiles", JSON.parse(exportAutotileMetadata("blob-47", 16, 8, "phaser-json")).tileCount);
const patches = computeNineSlicePatches(16, 16, { left: 4, right: 4, top: 4, bottom: 4 }, 128, 64);
console.log("Panel patches", patches.length);

const alpha = Uint8Array.from({ length: 64 }, (_, i) => i % 8 >= 3 && i % 8 <= 4 ? 255 : 0);
const sdf = computeSignedDistanceField(alpha, 8, 8, 2);
const glyph = { id: 73, char: "I", x: 0, y: 0, width: 8, height: 8, xoffset: 0, yoffset: 0, xadvance: 8 };
console.log("Distance field", sdf.length, "samples");
console.log(exportBmFontText("Sample", 8, 8, 8, 8, "glyph.png", [glyph], 0, 2));
