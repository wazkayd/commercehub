import { crc32, deflateSync } from "node:zlib";

type Rgb = readonly [number, number, number];

export type PlaceholderShape = "circle" | "square" | "diamond" | "ring" | "pill";

interface PlaceholderOptions {
  size?: number;
  background: Rgb;
  accent: Rgb;
  shape: PlaceholderShape;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** True when the point (x, y), in -1..1 coordinates, lies inside the shape. */
function inside(shape: PlaceholderShape, x: number, y: number): boolean {
  switch (shape) {
    case "circle":
      return x * x + y * y <= 0.36;
    case "ring": {
      const distance = x * x + y * y;
      return distance <= 0.4 && distance >= 0.16;
    }
    case "square":
      return Math.abs(x) <= 0.52 && Math.abs(y) <= 0.52;
    case "diamond":
      return Math.abs(x) + Math.abs(y) <= 0.7;
    case "pill":
      return Math.abs(y) <= 0.3 && (Math.abs(x) <= 0.4 || (Math.abs(x) - 0.4) ** 2 + y * y <= 0.09);
  }
}

/**
 * Draws a simple, obviously illustrative product image as a PNG, using only Node's standard
 * library. The demo store needs pictures, and generating them avoids shipping or downloading
 * photographs the project has no rights to.
 */
export function renderPlaceholderPng(options: PlaceholderOptions): Buffer {
  const size = options.size ?? 640;
  const [backgroundR, backgroundG, backgroundB] = options.background;
  const [accentR, accentG, accentB] = options.accent;

  // Each row is one filter byte (0 = none) followed by RGB triples.
  const rowLength = 1 + size * 3;
  const raw = Buffer.alloc(rowLength * size);

  for (let row = 0; row < size; row += 1) {
    const y = (row / (size - 1)) * 2 - 1;
    // A gentle top-to-bottom shade gives the flat background a little depth.
    const shade = 1 - (row / size) * 0.08;
    for (let column = 0; column < size; column += 1) {
      const x = (column / (size - 1)) * 2 - 1;
      const offset = row * rowLength + 1 + column * 3;

      const inShape = inside(options.shape, x, y);
      // A soft shadow below and to the right of the shape.
      const inShadow = !inShape && inside(options.shape, x - 0.04, y - 0.06);
      const factor = inShadow ? shade * 0.9 : shade;

      raw[offset] = inShape ? accentR : Math.round(backgroundR * factor);
      raw[offset + 1] = inShape ? accentG : Math.round(backgroundG * factor);
      raw[offset + 2] = inShape ? accentB : Math.round(backgroundB * factor);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(8, 8); // bit depth
  header.writeUInt8(2, 9); // colour type: truecolour RGB
  // compression, filter and interlace methods are all 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
