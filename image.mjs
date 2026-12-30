import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const input = path => ["-protocol_whitelist", "file,pipe", "-f", "image2", "-pattern_type", "none", "-i", resolve(path)];
const quiet = ["-v", "error"];

// Bound the RGBA buffers before decoding. One still image is sufficient for both
// the sprite workflows and the color example.
export function readImage(path) {
  const probe = execFileSync("ffprobe", [
    ...quiet, ...input(path), "-select_streams", "v:0",
    "-show_entries", "stream=width,height,codec_name", "-of", "json",
  ]);
  const { width, height, codec_name } = JSON.parse(probe).streams[0] ?? {};
  if (!["png", "mjpeg"].includes(codec_name) || !Number.isInteger(width) || !Number.isInteger(height)
    || width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new Error("Use a PNG or JPEG with dimensions from 1 to 4096 pixels.");
  }
  const size = width * height * 4;
  const rgba = execFileSync("ffmpeg", [
    ...quiet, "-nostdin", ...input(path), "-frames:v", "1", "-pix_fmt", "rgba", "-f", "rawvideo", "pipe:1",
  ], { maxBuffer: size });
  if (rgba.length !== size) throw new Error("Unexpected image size.");
  return { width, height, rgba };
}

export function encodePng(width, height, rgba) {
  return execFileSync("ffmpeg", [
    ...quiet, "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", width + "x" + height,
    "-i", "pipe:0", "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "pipe:1",
  ], { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), maxBuffer: rgba.length + 1024 * 1024 });
}
