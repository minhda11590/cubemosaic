// Cube Mosaic group-build codes, read in the browser: the same format as GroupPlan.encode in
// Packages/CubeKit/Sources/CubeCore/Mosaic/GroupPlan.swift, and the same zones (GroupPlan.zones).
// No dependencies; works in a browser (window.CubeMosaic) and in Node (require) for the tests.
(function (root) {
  "use strict";

  // CubeColor raw values in Swift: white, red, green, yellow, orange, blue.
  const COLOURS = ["white", "red", "green", "yellow", "orange", "blue"];
  const MAX_CODE_LENGTH = 20000;

  class CodeError extends Error {
    constructor(reason) {
      super(reason);
      this.name = "CodeError";
    }
  }

  /** base64url (no padding) to bytes; throws CodeError on anything else. */
  function base64urlBytes(code) {
    if (typeof code !== "string" || code.length === 0) throw new CodeError("empty");
    if (code.length > MAX_CODE_LENGTH) throw new CodeError("too long");
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new CodeError("not a code");
    if (code.length % 4 === 1) throw new CodeError("cut short");
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const bytes = [];
    let acc = 0, bits = 0;
    for (const ch of code) {
      acc = (acc << 6) | alphabet.indexOf(ch);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 255);
      }
      acc &= (1 << bits) - 1;
    }
    return bytes;
  }

  function utf8(bytes) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
    return Buffer.from(bytes).toString("utf8");
  }

  /** Version 1: version, cube size, width and height in stickers (2 bytes each), builders,
   *  share, title length, title (UTF-8), then 3 bits a sticker, row by row. */
  function decodeV1(b) {
    if (b.length < 9) throw new CodeError("cut short");
    const n = b[1], width = (b[2] << 8) | b[3], height = (b[4] << 8) | b[5];
    const builders = b[6], zone = b[7], titleCount = b[8];
    if (n < 2 || n > 5) throw new CodeError("unknown cube size");
    if (width <= 0 || height <= 0 || width % n !== 0 || height % n !== 0) throw new CodeError("bad size");
    if (b.length < 9 + titleCount) throw new CodeError("cut short");
    const title = utf8(b.slice(9, 9 + titleCount));
    const cells = [];
    let acc = 0, bits = 0;
    for (let i = 9 + titleCount; i < b.length; i++) {
      acc = (acc << 8) | b[i];
      bits += 8;
      while (bits >= 3 && cells.length < width * height) {
        bits -= 3;
        const raw = (acc >> bits) & 7;
        if (raw >= COLOURS.length) throw new CodeError("bad colour");
        cells.push(raw);
      }
      acc &= (1 << bits) - 1;
    }
    if (cells.length !== width * height) throw new CodeError("cut short");
    if (builders < 1 || zone >= builders) throw new CodeError("bad share");
    return { version: 1, title, cubeSize: n, width, height, builders, zone, cells };
  }

  /** 3 bits a sticker, `count` of them, from b[at...]. */
  function unpack(b, at, count) {
    const cells = [];
    let acc = 0, bits = 0;
    for (let i = at; i < b.length; i++) {
      acc = (acc << 8) | b[i];
      bits += 8;
      while (bits >= 3 && cells.length < count) {
        bits -= 3;
        const raw = (acc >> bits) & 7;
        if (raw >= COLOURS.length) throw new CodeError("bad colour");
        cells.push(raw);
      }
      acc &= (1 << bits) - 1;
    }
    if (cells.length !== count) throw new CodeError("cut short");
    return cells;
  }

  /** Runs: a byte each, colour × 32 + length − 1. */
  function unrun(b, at, count) {
    const cells = [];
    for (let i = at; i < b.length; i++) {
      const raw = b[i] >> 5, run = (b[i] & 31) + 1;
      if (raw >= COLOURS.length) throw new CodeError("bad colour");
      if (cells.length + run > count) throw new CodeError("bad size");
      for (let k = 0; k < run; k++) cells.push(raw);
    }
    if (cells.length !== count) throw new CodeError("cut short");
    return cells;
  }

  /** Version 2 (big walls): version, cube size, width and height in stickers, builders and
   *  share (2 bytes each), flags (1: only this builder's share, 2: run-length), title length,
   *  title; with only the share, its first place in the snake and its count (2 bytes each);
   *  then the stickers. A share-only code leaves the rest of the wall unknown (white). */
  function decodeV2(b) {
    if (b.length < 12) throw new CodeError("cut short");
    const n = b[1], width = (b[2] << 8) | b[3], height = (b[4] << 8) | b[5];
    const builders = (b[6] << 8) | b[7], zone = (b[8] << 8) | b[9], flags = b[10], titleCount = b[11];
    if (n < 2 || n > 5) throw new CodeError("unknown cube size");
    if (width <= 0 || height <= 0 || width % n !== 0 || height % n !== 0 || width * height > 1000000) throw new CodeError("bad size");
    if (builders < 1 || zone >= builders) throw new CodeError("bad share");
    if (flags & ~3) throw new CodeError("made by a newer app");
    if (b.length < 12 + titleCount) throw new CodeError("cut short");
    const title = utf8(b.slice(12, 12 + titleCount));
    let at = 12 + titleCount;
    const read = (count) => (flags & 2 ? unrun(b, at, count) : unpack(b, at, count));
    if (!(flags & 1)) {
      return { version: 2, title, cubeSize: n, width, height, builders, zone, cells: read(width * height) };
    }
    if (b.length < at + 4) throw new CodeError("cut short");
    const start = (b[at] << 8) | b[at + 1], count = (b[at + 2] << 8) | b[at + 3];
    at += 4;
    const blank = { cubeSize: n, width, height };
    const order = snake(blank);
    if (count < 1 || start + count > order.length) throw new CodeError("bad share");
    const faces = read(count * n * n);
    const share = order.slice(start, start + count);
    const cells = new Array(width * height).fill(0);
    share.forEach((block, k) => {
      for (let r = 0; r < n; r++)
        for (let c = 0; c < n; c++) cells[(block.row * n + r) * width + block.column * n + c] = faces[k * n * n + r * n + c];
    });
    return { version: 2, title, cubeSize: n, width, height, builders, zone, cells, share };
  }

  const DECODERS = { 1: decodeV1, 2: decodeV2 };

  /** The invite in a code, or a CodeError saying why not. */
  function decode(code) {
    const b = base64urlBytes(code);
    if (b.length === 0) throw new CodeError("empty");
    const read = DECODERS[b[0]];
    if (!read) throw new CodeError("made by a newer app");
    return read(b);
  }

  /** The code in a link: https://<host>/join#<code>, cubemosaic://join/<code>, or the code itself. */
  function codeFromLink(text) {
    const s = String(text || "").trim();
    const hash = s.indexOf("#");
    if (hash >= 0) return s.slice(hash + 1);
    const m = s.match(/^cubemosaic:\/\/join\/(.+)$/);
    if (m) return m[1];
    return s;
  }

  // MARK: The picture

  function columns(p) { return p.width / p.cubeSize; }
  function rowsOfBlocks(p) { return p.height / p.cubeSize; }
  function cell(p, r, c) { return p.cells[r * p.width + c]; }

  /** The face one cube must show, row by row from its top left (raw colour numbers). */
  function face(p, block) {
    const out = [];
    for (let r = 0; r < p.cubeSize; r++)
      for (let c = 0; c < p.cubeSize; c++) out.push(cell(p, block.row * p.cubeSize + r, block.column * p.cubeSize + c));
    return out;
  }

  /** A…Z, then AA, AB… as GroupPlan's Block.rowName. */
  function rowName(row) {
    let n = Math.max(0, row), letters = "";
    do {
      letters = String.fromCharCode(65 + (n % 26)) + letters;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return letters;
  }

  /** "A1" for the top-left block: letters per row, a number per column. */
  function label(block) { return rowName(block.row) + (block.column + 1); }

  /** One for a one-colour block, more the more stickers differ from its main colour. */
  function weight(f) {
    const counts = {};
    for (const c of f) counts[c] = (counts[c] || 0) + 1;
    const main = Math.max(...Object.values(counts));
    return main === f.length ? 1 : 2 + f.length - main;
  }

  /** Left to right on the first row, right to left on the next… */
  function snake(p) {
    const out = [];
    for (let r = 0; r < rowsOfBlocks(p); r++) {
      const row = [];
      for (let c = 0; c < columns(p); c++) row.push({ row: r, column: c });
      if (r % 2 === 1) row.reverse();
      out.push(...row);
    }
    return out;
  }

  /** The blocks shared between `builders`, exactly as GroupPlan.zones. */
  function zones(p, builders) {
    const order = snake(p);
    const k = Math.min(Math.max(1, builders), order.length);
    const weights = order.map((b) => weight(face(p, b)));
    const total = weights.reduce((a, b) => a + b, 0);
    const out = [[]];
    let done = 0;
    order.forEach((block, i) => {
      const zone = out.length - 1;
      const blocksLeft = order.length - i, zonesLeft = k - zone;
      if (out[zone].length > 0 && zone < k - 1 &&
          (done >= (total * (zone + 1)) / k || blocksLeft < zonesLeft)) {
        out.push([]);
      }
      out[out.length - 1].push(block);
      done += weights[i];
    });
    return out;
  }

  const api = { COLOURS, CodeError, decode, codeFromLink, face, label, rowName, weight, snake, zones, columns, rowsOfBlocks };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CubeMosaic = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
