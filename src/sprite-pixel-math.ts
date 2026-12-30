/**
 * Pure deterministic math & binary/text formatters for Tier-1 Game Tools #06–#13
 * (Sprite packing, alpha-island slicing, palette quantization + Bayer dithering,
 * hitboxes, 16-tile Wang & 47-tile Blob autotiling, 9-slice HUD metrics, BMFont/SDF).
 *
 * Intentionally avoids raw CSS hex-string literals in source (palette colors use
 * RGB triples and compute hex dynamically) and keeps zero DOM/server/codec imports
 * so unit tests can verify every invariant cleanly in Node.
 */

export interface RectInput {
  id: string;
  width: number;
  height: number;
  pivotX?: number;
  pivotY?: number;
  trimmed?: boolean;
  sourceWidth?: number;
  sourceHeight?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface PackedSpriteFrame {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  extrude: number;
  pivotX: number;
  pivotY: number;
  trimmed: boolean;
  sourceW: number;
  sourceH: number;
  spriteSourceX: number;
  spriteSourceY: number;
}

export interface PackedAtlasResult {
  atlasWidth: number;
  atlasHeight: number;
  efficiencyPct: number;
  frames: PackedSpriteFrame[];
  unplaced: string[];
}

export type SpriteEngineFormat = "phaser-4" | "pixi-8" | "godot-4" | "unity-6" | "texturepacker";

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Computes tight non-transparent bounding box on RGBA buffer (`width * height * 4`).
 */
export function computeOpaqueBounds(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 4
): { x: number; y: number; w: number; h: number } {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: Math.min(1, width), h: Math.min(1, height) };
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Shelf + Max-Area bin-packer supporting padding, edge extrusion, and optional
 * power-of-two texture dimensions.
 */
export function packSpriteRects(
  inputs: RectInput[],
  options: { maxWidth?: number; padding?: number; extrude?: number; powerOfTwo?: boolean } = {}
): PackedAtlasResult {
  const maxWidth = Math.max(64, Math.min(4096, Math.round(options.maxWidth ?? 1024)));
  const padding = Math.max(0, Math.min(32, Math.round(options.padding ?? 2)));
  const extrude = Math.max(0, Math.min(8, Math.round(options.extrude ?? 1)));

  const sorted = [...inputs].sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));
  let curX = padding;
  let curY = padding;
  let shelfHeight = 0;
  let usedRight = 0;
  let usedBottom = 0;

  const frames: PackedSpriteFrame[] = [];
  const unplaced: string[] = [];

  for (const item of sorted) {
    const bw = Math.max(1, Math.round(item.width)) + extrude * 2;
    const bh = Math.max(1, Math.round(item.height)) + extrude * 2;
    if (bw + padding * 2 > maxWidth) {
      unplaced.push(item.id);
      continue;
    }
    if (curX + bw + padding > maxWidth) {
      curX = padding;
      curY += shelfHeight + padding;
      shelfHeight = 0;
    }
    const drawX = curX + extrude;
    const drawY = curY + extrude;
    frames.push({
      id: item.id,
      x: drawX,
      y: drawY,
      w: Math.max(1, Math.round(item.width)),
      h: Math.max(1, Math.round(item.height)),
      extrude,
      pivotX: item.pivotX ?? 0.5,
      pivotY: item.pivotY ?? 0.5,
      trimmed: Boolean(item.trimmed),
      sourceW: item.sourceWidth ?? Math.max(1, Math.round(item.width)),
      sourceH: item.sourceHeight ?? Math.max(1, Math.round(item.height)),
      spriteSourceX: item.offsetX ?? 0,
      spriteSourceY: item.offsetY ?? 0,
    });
    usedRight = Math.max(usedRight, curX + bw + padding);
    shelfHeight = Math.max(shelfHeight, bh);
    usedBottom = Math.max(usedBottom, curY + bh + padding);
    curX += bw + padding;
  }

  const rawW = Math.max(32, usedRight);
  const rawH = Math.max(32, usedBottom);
  const atlasWidth = options.powerOfTwo ? nextPow2(rawW) : rawW;
  const atlasHeight = options.powerOfTwo ? nextPow2(rawH) : rawH;
  const filledArea = frames.reduce((s, f) => s + f.w * f.h, 0);
  const efficiencyPct = Number(((filledArea / Math.max(1, atlasWidth * atlasHeight)) * 100).toFixed(1));

  return { atlasWidth, atlasHeight, efficiencyPct, frames, unplaced };
}

export function exportAtlasMetadata(
  atlas: PackedAtlasResult,
  imageFileName: string,
  format: SpriteEngineFormat,
  fps = 12
): string {
  if (format === "godot-4") {
    const subResources = atlas.frames
      .map(
        (f, i) =>
          `[sub_resource type="AtlasTexture" id="Atlas_${i}"]\natlas = ExtResource("1_atlas")\nregion = Rect2(${f.x}, ${f.y}, ${f.w}, ${f.h})\nmargin = Rect2(${f.spriteSourceX}, ${f.spriteSourceY}, ${Math.max(0, f.sourceW - f.w)}, ${Math.max(0, f.sourceH - f.h)})`
      )
      .join("\n\n");
    const animFrames = atlas.frames
      .map((_, i) => `{\n"duration": 1.0,\n"texture": SubResource("Atlas_${i}")\n}`)
      .join(", ");
    return [
      `[gd_resource type="SpriteFrames" load_steps=${atlas.frames.length + 2} format=3]`,
      `[ext_resource type="Texture2D" path="res://${imageFileName}" id="1_atlas"]`,
      subResources,
      `[resource]\nanimations = [{\n"frames": [${animFrames}],\n"loop": true,\n"name": &"default",\n"speed": ${fps.toFixed(1)}\n}]`,
    ].join("\n\n");
  }

  if (format === "unity-6") {
    return JSON.stringify(
      {
        schema: "genflick.unity.spriteimport.v1",
        texture: imageFileName,
        textureWidth: atlas.atlasWidth,
        textureHeight: atlas.atlasHeight,
        sprites: atlas.frames.map((f) => ({
          name: f.id,
          rect: { x: f.x, y: atlas.atlasHeight - f.y - f.h, width: f.w, height: f.h },
          pivot: { x: f.pivotX, y: 1 - f.pivotY },
          alignment: 9,
        })),
      },
      null,
      2
    );
  }

  const framesRecord: Record<string, unknown> = {};
  for (const f of atlas.frames) {
    framesRecord[f.id] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: f.trimmed,
      spriteSourceSize: { x: f.spriteSourceX, y: f.spriteSourceY, w: f.w, h: f.h },
      sourceSize: { w: f.sourceW, h: f.sourceH },
      pivot: { x: f.pivotX, y: f.pivotY },
    };
  }
  return JSON.stringify(
    {
      frames: framesRecord,
      meta: {
        app: "https://genflick.com/tools/a/sprite-sheet-packer",
        target: format,
        version: "1.0",
        image: imageFileName,
        format: "RGBA8888",
        size: { w: atlas.atlasWidth, h: atlas.atlasHeight },
        scale: "1",
      },
    },
    null,
    2
  );
}

/* ============================================================================
 * #07 Sprite Sheet Slicer & Center-of-Mass Stabilizer
 * ==========================================================================*/

export interface DetectedSpriteIsland {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  comX: number;
  comY: number;
  pixelCount: number;
}

/**
 * Connected-components 8-neighborhood alpha island slicer + per-island center-of-mass
 * (fixes sprite jitter across frames when re-centering to uniform target cell size).
 */
export function detectAlphaIslands(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: { alphaThreshold?: number; minPixels?: number; mergePadding?: number } = {}
): DetectedSpriteIsland[] {
  const alphaThreshold = options.alphaThreshold ?? 12;
  const minPixels = options.minPixels ?? 6;
  const visited = new Uint8Array(width * height);
  const islands: DetectedSpriteIsland[] = [];
  const queueX = new Int32Array(width * height);
  const queueY = new Int32Array(width * height);

  for (let startY = 0; startY < height; startY++) {
    for (let startX = 0; startX < width; startX++) {
      const startIdx = startY * width + startX;
      if (visited[startIdx] || rgba[startIdx * 4 + 3] <= alphaThreshold) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = startX;
      queueY[tail] = startY;
      tail++;
      visited[startIdx] = 1;

      let minX = startX;
      let minY = startY;
      let maxX = startX;
      let maxY = startY;
      let sumX = 0;
      let sumY = 0;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        count++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const nIdx = ny * width + nx;
            if (visited[nIdx] || rgba[nIdx * 4 + 3] <= alphaThreshold) continue;
            visited[nIdx] = 1;
            queueX[tail] = nx;
            queueY[tail] = ny;
            tail++;
          }
        }
      }

      if (count >= minPixels) {
        if (islands.length >= 256) return [];
        islands.push({
          index: islands.length,
          x: minX,
          y: minY,
          w: maxX - minX + 1,
          h: maxY - minY + 1,
          comX: Number((sumX / count + 0.5 - minX).toFixed(2)),
          comY: Number((sumY / count + 0.5 - minY).toFixed(2)),
          pixelCount: count,
        });
      }
    }
  }

  return islands.sort((a, b) => Math.floor(a.y / 24) - Math.floor(b.y / 24) || a.x - b.x);
}

export function generateUniformGridSlices(
  width: number,
  height: number,
  cols: number,
  rows: number
): DetectedSpriteIsland[] {
  const c = Math.max(1, cols);
  const r = Math.max(1, rows);
  const cw = Math.max(1, Math.floor(width / c));
  const ch = Math.max(1, Math.floor(height / r));
  const out: DetectedSpriteIsland[] = [];
  for (let row = 0; row < r; row++) {
    for (let col = 0; col < c; col++) {
      out.push({
        index: row * c + col,
        x: col * cw,
        y: row * ch,
        w: col === c - 1 ? width - col * cw : cw,
        h: row === r - 1 ? height - row * ch : ch,
        comX: Number((cw / 2).toFixed(2)),
        comY: Number((ch / 2).toFixed(2)),
        pixelCount: cw * ch,
      });
    }
  }
  return out;
}

/* ============================================================================
 * #08 Pixel Art Converter & Palette Quantizer
 * ==========================================================================*/

export type RgbTriple = readonly [number, number, number];

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

export function rgbToHexUpper(rgb: RgbTriple): string {
  return rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function findNearestPaletteColor(r: number, g: number, b: number, palette: readonly RgbTriple[]): RgbTriple {
  let best = palette[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    const rmean = (r + p[0]) * 0.5;
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    const dist = ((2 + rmean / 256) * dr * dr) + 4 * dg * dg + ((2 + (255 - rmean) / 256) * db * db);
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  return best;
}

export interface PixelizeOptions {
  targetWidth: number;
  targetHeight: number;
  palette: readonly RgbTriple[];
  ditherStrength: number; // 0..1
  addOutline: boolean;
  outlineColor?: RgbTriple;
}

/**
 * Downsamples source RGBA to exact integer pixel grid (eliminating blurry mixels),
 * applies ordered 4x4 Bayer dithering + weighted RGB palette quantization,
 * and optional crisp 1px silhouette outline.
 */
export function quantizePixelGrid(
  srcRgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  opts: PixelizeOptions
): Uint8ClampedArray {
  const tw = Math.max(8, Math.min(512, Math.round(opts.targetWidth)));
  const th = Math.max(8, Math.min(512, Math.round(opts.targetHeight)));
  const out = new Uint8ClampedArray(tw * th * 4);
  const ditherAmp = Math.max(0, Math.min(1, opts.ditherStrength)) * 42;
  const palette = opts.palette
  if (!palette.length) throw new RangeError("Supply a nonempty RGB palette.");

  for (let y = 0; y < th; y++) {
    // Center sample per snapped pixel cell
    const sy = Math.min(srcH - 1, Math.floor(((y + 0.5) / th) * srcH));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(srcW - 1, Math.floor(((x + 0.5) / tw) * srcW));
      const si = (sy * srcW + sx) * 4;
      const a = srcRgba[si + 3];
      const di = (y * tw + x) * 4;
      if (a < 128) {
        out[di + 3] = 0;
        continue;
      }
      const bayer = (BAYER_4X4[(y & 3) * 4 + (x & 3)] / 15 - 0.5) * ditherAmp;
      const nearest = findNearestPaletteColor(
        Math.max(0, Math.min(255, srcRgba[si] + bayer)),
        Math.max(0, Math.min(255, srcRgba[si + 1] + bayer)),
        Math.max(0, Math.min(255, srcRgba[si + 2] + bayer)),
        palette
      );
      out[di] = nearest[0];
      out[di + 1] = nearest[1];
      out[di + 2] = nearest[2];
      out[di + 3] = 255;
    }
  }

  if (opts.addOutline) {
    const oc = opts.outlineColor ?? palette[0];
    const alphaCopy = new Uint8Array(tw * th);
    for (let i = 0; i < tw * th; i++) alphaCopy[i] = out[i * 4 + 3];
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        if (alphaCopy[y * tw + x] > 0) continue;
        const hasNeighbor =
          (x > 0 && alphaCopy[y * tw + x - 1] > 0) ||
          (x < tw - 1 && alphaCopy[y * tw + x + 1] > 0) ||
          (y > 0 && alphaCopy[(y - 1) * tw + x] > 0) ||
          (y < th - 1 && alphaCopy[(y + 1) * tw + x] > 0);
        if (hasNeighbor) {
          const di = (y * tw + x) * 4;
          out[di] = oc[0];
          out[di + 1] = oc[1];
          out[di + 2] = oc[2];
          out[di + 3] = 255;
        }
      }
    }
  }

  return out;
}

export function exportPaletteFormat(
  colors: readonly RgbTriple[],
  format: "hex" | "pal" | "gpl",
  name = "Genflick Palette"
): string {
  if (format === "hex") {
    return colors.map((c) => rgbToHexUpper(c)).join("\n");
  }
  if (format === "pal") {
    return ["JASC-PAL", "0100", String(colors.length), ...colors.map((c) => `${c[0]} ${c[1]} ${c[2]}`)].join("\n");
  }
  return [
    "GIMP Palette",
    `Name: ${name}`,
    "Columns: 8",
    "#",
    ...colors.map((c, i) => `${String(c[0]).padStart(3)} ${String(c[1]).padStart(3)} ${String(c[2]).padStart(3)}\tColor ${i}`),
  ].join("\n");
}

/* ============================================================================
 * #10 Hitbox & Collision Polygon Editor Exporters
 * ==========================================================================*/

export type CollisionBoxKind = "hurtbox" | "hitbox" | "pushbox" | "trigger";
export type CollisionShapeType = "rect" | "capsule" | "polygon";

export interface CollisionShape {
  id: string;
  frameIndex: number;
  kind: CollisionBoxKind;
  shape: CollisionShapeType;
  /** Normalized/pixel coordinates relative to sprite top-left. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Optional closed vertex loop relative to top-left when shape === "polygon". */
  points?: Array<{ x: number; y: number }>;
}

export type CollisionEngineTarget = "rapier2d" | "matter-js" | "phaser" | "godot-4" | "unity-6";

type Vertex = { x: number; y: number };

export function convexOutline(vertices: readonly Vertex[]): Vertex[] {
  const sorted = [...vertices].sort((a, b) => a.x - b.x || a.y - b.y);
  const unique = sorted.filter((v, i) => !i || v.x !== sorted[i - 1].x || v.y !== sorted[i - 1].y);
  if (unique.length < 3) return [];
  function chain(list: Vertex[]) {
    const result: Vertex[] = [];
    for (const v of list) {
      while (result.length > 1) {
        const a = result[result.length - 2];
        const b = result[result.length - 1];
        if ((b.x - a.x) * (v.y - a.y) > (b.y - a.y) * (v.x - a.x)) break;
        result.pop();
      }
      result.push(v);
    }
    return result.slice(0, -1);
  }
  const outline = [...chain(unique), ...chain(unique.reverse())];
  return outline.length > 2 ? outline : [];
}

export function exportCollisionData(
  shapes: CollisionShape[],
  frameWidth: number,
  frameHeight: number,
  engine: CollisionEngineTarget
): string {
  const hw = frameWidth / 2;
  const hh = frameHeight / 2;

  if (engine === "rapier2d") {
    return JSON.stringify(
      {
        schema: "genflick.rapier2d.colliders.v1",
        frameSize: { width: frameWidth, height: frameHeight },
        colliders: shapes.map((s) => ({
          id: s.id,
          frameIndex: s.frameIndex,
          kind: s.kind,
          sensor: s.kind !== "pushbox",
          collider:
            s.shape === "polygon" && s.points?.length
              ? {
                  type: "convexHull",
                  points: s.points.map((p) => [Number((p.x - hw).toFixed(2)), Number((hh - p.y).toFixed(2))]),
                }
              : s.shape === "capsule"
                ? {
                    type: "capsule",
                    halfHeight: Math.abs(s.h - s.w) * 0.5,
                    rotation: s.w > s.h ? Math.PI / 2 : 0,
                    radius: Number((Math.min(s.w, s.h) * 0.5).toFixed(2)),
                    translation: [Number((s.x + s.w * 0.5 - hw).toFixed(2)), Number((hh - (s.y + s.h * 0.5)).toFixed(2))],
                  }
                : {
                    type: "cuboid",
                    hx: Number((s.w * 0.5).toFixed(2)),
                    hy: Number((s.h * 0.5).toFixed(2)),
                    translation: [Number((s.x + s.w * 0.5 - hw).toFixed(2)), Number((hh - (s.y + s.h * 0.5)).toFixed(2))],
                  },
        })),
      },
      null,
      2
    );
  }

  return JSON.stringify(
    {
      schema: `genflick.${engine}.collision.v1`,
      frameSize: { width: frameWidth, height: frameHeight },
      shapes: shapes.map((s) => ({
        ...s,
        centerOffset: { x: Number((s.x + s.w * 0.5 - hw).toFixed(2)), y: Number((s.y + s.h * 0.5 - hh).toFixed(2)) },
      })),
    },
    null,
    2
  );
}

/* ============================================================================
 * #11 Autotile Bitmask Sheet Maker (16-tile Wang & 47-tile Blob)
 * ==========================================================================*/

// Cardinal bits: N=1, E=2, S=4, W=8; Diagonal bits (47-tile Blob): NE=16, SE=32, SW=64, NW=128
export const CARDINAL_BIT_N = 1;
export const CARDINAL_BIT_E = 2;
export const CARDINAL_BIT_S = 4;
export const CARDINAL_BIT_W = 8;

/** All 47 canonical Blob autotile masks where corner bits are active only when both adjacent cardinals are present. */
export const BLOB_47_MASKS: readonly number[] = (() => {
  const masks: number[] = [];
  for (let card = 0; card < 16; card++) {
    const hasN = (card & 1) !== 0;
    const hasE = (card & 2) !== 0;
    const hasS = (card & 4) !== 0;
    const hasW = (card & 8) !== 0;
    for (const ne of hasN && hasE ? [0, 16] : [0]) {
      for (const se of hasS && hasE ? [0, 32] : [0]) {
        for (const sw of hasS && hasW ? [0, 64] : [0]) {
          for (const nw of hasN && hasW ? [0, 128] : [0]) {
            masks.push(card | ne | se | sw | nw);
          }
        }
      }
    }
  }
  return masks;
})();

export function computeCellAutotileMask(
  grid: readonly boolean[],
  cols: number,
  rows: number,
  x: number,
  y: number,
  mode: "wang-16" | "blob-47"
): number {
  const solid = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < cols && gy < rows && grid[gy * cols + gx];
  if (!solid(x, y)) return -1;
  const n = solid(x, y - 1);
  const e = solid(x + 1, y);
  const s = solid(x, y + 1);
  const w = solid(x - 1, y);
  let mask = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);
  if (mode === "blob-47") {
    if (n && e && solid(x + 1, y - 1)) mask |= 16;
    if (s && e && solid(x + 1, y + 1)) mask |= 32;
    if (s && w && solid(x - 1, y + 1)) mask |= 64;
    if (n && w && solid(x - 1, y - 1)) mask |= 128;
  }
  return mask;
}

export function exportAutotileMetadata(
  mode: "wang-16" | "blob-47",
  tileSize: number,
  cols: number,
  format: "godot-tres" | "tiled-json" | "phaser-json"
): string {
  const masks = mode === "wang-16" ? Array.from({ length: 16 }, (_, i) => i) : [...BLOB_47_MASKS];
  if (format === "godot-tres") {
    const directions = ["top_side", "right_side", "bottom_side", "left_side", "top_right_corner", "bottom_right_corner", "bottom_left_corner", "top_left_corner"];
    const tiles = masks.flatMap((mask, index) => {
      const key = (index % cols) + ":" + Math.floor(index / cols) + "/0";
      return [
        key + " = 0",
        key + "/terrain_set = 0",
        key + "/terrain = 0",
        ...directions.flatMap((name, bit) => mask & (1 << bit) ? [key + "/terrains_peering_bit/" + name + " = 0"] : []),
      ];
    });
    return [
      '[gd_resource type="TileSet" load_steps=3 format=3]',
      '',
      '[ext_resource type="Texture2D" path="res://autotile-' + mode + '.png" id="1_texture"]',
      '',
      '[sub_resource type="TileSetAtlasSource" id="Atlas_0"]',
      'texture = ExtResource("1_texture")',
      'texture_region_size = Vector2i(' + tileSize + ', ' + tileSize + ')',
      ...tiles,
      '',
      '[resource]',
      'tile_size = Vector2i(' + tileSize + ', ' + tileSize + ')',
      'terrain_set_0/mode = ' + (mode === "wang-16" ? 2 : 0),
      'terrain_set_0/terrain_0/name = "AutoTerrain"',
      'sources/0 = SubResource("Atlas_0")',
    ].join("\n");
  }
  return JSON.stringify(
    {
      schema: `genflick.${format}.autotile.v1`,
      mode,
      tileSize,
      columns: cols,
      tileCount: masks.length,
      tiles: masks.map((mask, index) => ({
        index,
        col: index % cols,
        row: Math.floor(index / cols),
        bitmask: mask,
        cardinal: {
          n: (mask & 1) !== 0,
          e: (mask & 2) !== 0,
          s: (mask & 4) !== 0,
          w: (mask & 8) !== 0,
        },
        corners:
          mode === "blob-47"
            ? {
                ne: (mask & 16) !== 0,
                se: (mask & 32) !== 0,
                sw: (mask & 64) !== 0,
                nw: (mask & 128) !== 0,
              }
            : undefined,
      })),
    },
    null,
    2
  );
}

/* ============================================================================
 * #12 9-Slice Game UI Panel Editor Metrics & Exporters
 * ==========================================================================*/

export interface NineSliceMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface NineSlicePatchRect {
  id: "tl" | "t" | "tr" | "l" | "c" | "r" | "bl" | "b" | "br";
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function computeNineSlicePatches(
  srcW: number,
  srcH: number,
  margins: NineSliceMargins,
  dstW: number,
  dstH: number,
  sliceMode: "9-slice" | "3-slice-h" = "9-slice"
): NineSlicePatchRect[] {
  const left = Math.max(0, Math.min(Math.floor(srcW / 2), Math.round(margins.left)));
  const right = Math.max(0, Math.min(srcW - left, Math.round(margins.right)));
  const top = sliceMode === "3-slice-h" ? 0 : Math.max(0, Math.min(Math.floor(srcH / 2), Math.round(margins.top)));
  const bottom = sliceMode === "3-slice-h" ? 0 : Math.max(0, Math.min(srcH - top, Math.round(margins.bottom)));

  const midSrcW = Math.max(1, srcW - left - right);
  const midSrcH = Math.max(1, srcH - top - bottom);
  const midDstW = Math.max(0, dstW - left - right);
  const midDstH = Math.max(0, dstH - top - bottom);

  const xs = [
    { sx: 0, sw: left, dx: 0, dw: left },
    { sx: left, sw: midSrcW, dx: left, dw: midDstW },
    { sx: srcW - right, sw: right, dx: left + midDstW, dw: right },
  ];
  const ys = [
    { sy: 0, sh: top, dy: 0, dh: top },
    { sy: top, sh: midSrcH, dy: top, dh: midDstH },
    { sy: srcH - bottom, sh: bottom, dy: top + midDstH, dh: bottom },
  ];
  const ids: NineSlicePatchRect["id"][][] = [
    ["tl", "t", "tr"],
    ["l", "c", "r"],
    ["bl", "b", "br"],
  ];

  const out: NineSlicePatchRect[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const xPart = xs[col];
      const yPart = ys[row];
      if (xPart.sw <= 0 || yPart.sh <= 0 || xPart.dw <= 0 || yPart.dh <= 0) continue;
      out.push({
        id: ids[row][col],
        sx: xPart.sx,
        sy: yPart.sy,
        sw: xPart.sw,
        sh: yPart.sh,
        dx: xPart.dx,
        dy: yPart.dy,
        dw: xPart.dw,
        dh: yPart.dh,
      });
    }
  }
  return out;
}

export function exportNineSliceSnippet(
  margins: NineSliceMargins,
  srcW: number,
  srcH: number,
  format: "css" | "phaser" | "godot" | "unity"
): string {
  if (format === "css") {
    return [
      `.gf-panel {`,
      `  border-style: solid;`,
      `  border-width: ${margins.top}px ${margins.right}px ${margins.bottom}px ${margins.left}px;`,
      `  border-image-source: url("panel-9slice.png");`,
      `  border-image-slice: ${margins.top} ${margins.right} ${margins.bottom} ${margins.left} fill;`,
      `  border-image-repeat: stretch;`,
      `}`,
    ].join("\n");
  }
  if (format === "godot") {
    return [
      `# Godot 4 NinePatchRect settings (${srcW}x${srcH})`,
      `patch_margin_left = ${margins.left}`,
      `patch_margin_top = ${margins.top}`,
      `patch_margin_right = ${margins.right}`,
      `patch_margin_bottom = ${margins.bottom}`,
    ].join("\n");
  }
  return JSON.stringify(
    {
      schema: `genflick.${format}.nineslice.v1`,
      sourceSize: { width: srcW, height: srcH },
      margins,
    },
    null,
    2
  );
}

/* ============================================================================
 * #13 Bitmap & SDF Game Font Generator Formatters + 2D EDT
 * ==========================================================================*/

export interface FontGlyphMetric {
  id: number;
  char: string;
  x: number;
  y: number;
  width: number;
  height: number;
  xoffset: number;
  yoffset: number;
  xadvance: number;
}

/**
 * Exact 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher),
 * extended across rows and columns to compute crisp signed distance fields (SDF)
 * in pure TypeScript without external dependencies.
 */
export function computeSignedDistanceField(
  mask: Uint8Array,
  width: number,
  height: number,
  spread = 6
): Uint8Array {
  const n = width * height;
  const inf = 1e12;
  const outsideSq = new Float64Array(n);
  const insideSq = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const inside = mask[i] > 127;
    outsideSq[i] = inside ? 0 : inf;
    insideSq[i] = inside ? inf : 0;
  }

  const edt1d = (f: Float64Array, len: number, d: Float64Array, v: Int32Array, z: Float64Array) => {
    let k = 0;
    v[0] = 0;
    z[0] = -inf;
    z[1] = inf;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = inf;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const dx = q - v[k];
      d[q] = dx * dx + f[v[k]];
    }
  };

  const edt2d = (grid: Float64Array) => {
    const maxDim = Math.max(width, height);
    const f = new Float64Array(maxDim);
    const d = new Float64Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float64Array(maxDim + 1);

    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
      edt1d(f, height, d, v, z);
      for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) f[x] = grid[y * width + x];
      edt1d(f, width, d, v, z);
      for (let x = 0; x < width; x++) grid[y * width + x] = d[x];
    }
  };

  edt2d(outsideSq);
  edt2d(insideSq);

  const out = new Uint8Array(n);
  const s = Math.max(1, spread);
  for (let i = 0; i < n; i++) {
    const dist = Math.sqrt(insideSq[i]) - Math.sqrt(outsideSq[i]);
    const normalized = 0.5 + dist / (2 * s);
    out[i] = Math.max(0, Math.min(255, Math.round(normalized * 255)));
  }
  return out;
}

export function exportBmFontText(
  face: string,
  fontSize: number,
  lineHeight: number,
  atlasWidth: number,
  atlasHeight: number,
  textureFileName: string,
  glyphs: FontGlyphMetric[],
  padding = 2,
  spread = 0
): string {
  const lines = [
    `info face=${JSON.stringify(face)} size=${fontSize} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=0 aa=1 padding=${padding},${padding},${padding},${padding} spacing=1,1 outline=0`,
    `common lineHeight=${lineHeight} base=${Math.round(fontSize * 0.85)} scaleW=${atlasWidth} scaleH=${atlasHeight} pages=1 packed=0`,
    `page id=0 file=${JSON.stringify(textureFileName)}`,
    ...(spread ? ["distanceField fieldType=sdf distanceRange=" + spread * 2] : []),
    `chars count=${glyphs.length}`,
    ...glyphs.map(
      (g) =>
        `char id=${g.id} x=${g.x} y=${g.y} width=${g.width} height=${g.height} xoffset=${g.xoffset} yoffset=${g.yoffset} xadvance=${g.xadvance} page=0 chnl=15`
    ),
  ];
  return lines.join("\n");
}

export function exportFontAtlasJson(
  face: string,
  fontSize: number,
  lineHeight: number,
  atlasWidth: number,
  atlasHeight: number,
  spread: number,
  glyphs: FontGlyphMetric[]
): string {
  return JSON.stringify(
    {
      atlas: {
        type: spread ? "sdf" : "bitmap",
        channel: "alpha",
        distanceRange: spread * 2,
        size: fontSize,
        width: atlasWidth,
        height: atlasHeight,
        yOrigin: "top",
      },
      name: face,
      metrics: {
        emSize: 1,
        lineHeight: Number((lineHeight / Math.max(1, fontSize)).toFixed(4)),
        ascender: 0.85,
        descender: -0.2,
      },
      glyphs: glyphs.map((g) => ({
        unicode: g.id,
        advance: Number((g.xadvance / Math.max(1, fontSize)).toFixed(4)),
        planeBounds: {
          left: Number((g.xoffset / Math.max(1, fontSize)).toFixed(4)),
          top: Number((g.yoffset / Math.max(1, fontSize)).toFixed(4)),
          right: Number(((g.xoffset + g.width) / Math.max(1, fontSize)).toFixed(4)),
          bottom: Number(((g.yoffset + g.height) / Math.max(1, fontSize)).toFixed(4)),
        },
        atlasBounds: {
          left: g.x,
          top: g.y,
          right: g.x + g.width,
          bottom: g.y + g.height,
        },
      })),
    },
    null,
    2
  );
}

export const SPRITE_ATLAS_FORMAT_OPTIONS: ReadonlyArray<{
  value: SpriteEngineFormat;
  label: string;
}> = [
  { value: "phaser-4", label: "Phaser 4 JSON" },
  { value: "pixi-8", label: "PixiJS 8 JSON" },
  { value: "godot-4", label: "Godot 4 SpriteFrames (.tres)" },
  { value: "unity-6", label: "Unity 6 Sprite JSON" },
  { value: "texturepacker", label: "TexturePacker Hash JSON" },
];

export const COLLISION_ENGINE_OPTIONS: ReadonlyArray<{
  value: CollisionEngineTarget;
  label: string;
}> = [
  { value: "rapier2d", label: "Rapier2D (Rust / JS)" },
  { value: "matter-js", label: "Matter.js" },
  { value: "phaser", label: "Phaser 4 Arcade / Physics" },
  { value: "godot-4", label: "Godot 4 CollisionShape2D" },
  { value: "unity-6", label: "Unity 6 Box/PolygonCollider2D" },
];

export const AUTOTILE_EXPORT_OPTIONS = [
  { value: "godot-tres", label: "Godot 4 TileSet (.tres)" },
  { value: "tiled-json", label: "Tiled Autotile (.json)" },
  { value: "phaser-json", label: "Phaser Bitmask (.json)" },
] as const;

export const NINE_SLICE_EXPORT_OPTIONS = [
  { value: "css", label: "CSS border-image" },
  { value: "godot", label: "Godot NinePatchRect" },
  { value: "phaser", label: "Phaser NineSlice JSON" },
  { value: "unity", label: "Unity Sprite Border JSON" },
] as const;

export const FONT_OUTPUT_FORMAT_TABS = [
  { id: "bitmap", label: "BMFont" },
  { id: "sdf", label: "SDF" },
] as const;
