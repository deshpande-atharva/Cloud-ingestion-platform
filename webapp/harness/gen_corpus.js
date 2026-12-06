#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = { seed: 42, count: 100, outputDir: "./corpus" };
  for (let i = 2; i < argv.length; i++) {
    switch (argv[i]) {
      case "--seed":
        args.seed = parseInt(argv[++i], 10);
        break;
      case "--count":
        args.count = parseInt(argv[++i], 10);
        break;
      case "--output-dir":
        args.outputDir = argv[++i];
        break;
      default:
        console.error(`Unknown flag: ${argv[i]}`);
        process.exit(1);
    }
  }
  return args;
}

// ---------------------------------------------------------------------------
// Seedable PRNG — xorshift128 (period 2^128-1, good enough for test data)
// ---------------------------------------------------------------------------
class SeededRNG {
  constructor(seed) {
    // Initialise state from a single 32-bit seed via splitmix32
    let s = seed >>> 0;
    const splitmix = () => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.s = [splitmix(), splitmix(), splitmix(), splitmix()];
    // Ensure no all-zero state
    if (this.s.every((v) => v === 0)) this.s[0] = 1;
  }

  /** Returns a 32-bit unsigned integer. */
  nextU32() {
    let t = this.s[3];
    t ^= t << 11;
    t ^= t >>> 8;
    this.s[3] = this.s[2];
    this.s[2] = this.s[1];
    this.s[1] = this.s[0];
    const s0 = this.s[0];
    t ^= s0;
    t ^= s0 >>> 19;
    this.s[0] = t >>> 0;
    return t >>> 0;
  }

  /** Returns a float in [0, 1). */
  next() {
    return this.nextU32() / 0x100000000;
  }

  /** Returns an integer in [min, max] (inclusive). */
  randInt(min, max) {
    return min + (this.nextU32() % (max - min + 1));
  }

  /** Fill a Buffer with pseudo-random bytes. */
  fillBuffer(buf) {
    const len = buf.length;
    let i = 0;
    // Write 4 bytes at a time
    for (; i + 3 < len; i += 4) {
      buf.writeUInt32LE(this.nextU32(), i);
    }
    // Remaining bytes
    if (i < len) {
      const last = this.nextU32();
      for (let j = 0; i < len; i++, j++) {
        buf[i] = (last >>> (j * 8)) & 0xff;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const { seed, count, outputDir } = parseArgs(process.argv);
  const rng = new SeededRNG(seed);

  const extensions = [".jpg", ".pdf", ".docx", ".txt"];
  const MIN_SIZE = 1024;           // 1 KB
  const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

  // Ensure output directory exists
  fs.mkdirSync(outputDir, { recursive: true });

  const manifest = [];

  for (let i = 0; i < count; i++) {
    const ext = extensions[rng.randInt(0, extensions.length - 1)];
    const size = rng.randInt(MIN_SIZE, MAX_SIZE);
    const filename = `file_${String(i).padStart(5, "0")}${ext}`;
    const filePath = path.join(outputDir, filename);

    // Generate deterministic random content
    const buf = Buffer.alloc(size);
    rng.fillBuffer(buf);

    // Write file
    fs.writeFileSync(filePath, buf);

    // Compute SHA-256
    const hash = crypto.createHash("sha256").update(buf).digest("hex");

    manifest.push({
      filename,
      size_bytes: size,
      sha256: hash,
    });

    // Progress indicator every 10 files
    if ((i + 1) % 10 === 0 || i + 1 === count) {
      process.stdout.write(`\rGenerated ${i + 1}/${count} files`);
    }
  }

  console.log(); // newline after progress

  // Write manifest
  const manifestPath = path.join(outputDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Manifest written to ${manifestPath}`);
}

main();
