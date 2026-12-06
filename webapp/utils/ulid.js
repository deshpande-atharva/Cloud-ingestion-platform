const crypto = require("crypto");

const ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford Base32
const ENCODING_LEN = ENCODING.length; // 32
const TIME_LEN = 10;
const RANDOM_LEN = 16;

let lastTime = 0;
let lastRandom = new Uint8Array(10);

/**
 * Generate a monotonic ULID (Universally Unique Lexicographically Sortable Identifier).
 * 26 characters: 10-char timestamp (48 bits) + 16-char randomness (80 bits).
 * Monotonic within the same millisecond.
 */
function ulid() {
  const now = Date.now();

  if (now === lastTime) {
    // Increment the random portion for monotonicity
    let i = lastRandom.length - 1;
    while (i >= 0) {
      lastRandom[i]++;
      if (lastRandom[i] < 256) break;
      lastRandom[i] = 0;
      i--;
    }
    if (i < 0) {
      throw new Error("ULID overflow: too many IDs generated in the same millisecond");
    }
  } else {
    lastTime = now;
    lastRandom = crypto.randomBytes(10);
  }

  let str = "";

  // Encode timestamp (48 bits) into 10 chars
  let t = now;
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    str = ENCODING[t % ENCODING_LEN] + str;
    t = Math.floor(t / ENCODING_LEN);
  }

  // Encode randomness (80 bits) into 16 chars
  const rand = lastRandom;
  // We pack 10 bytes into 16 base-32 characters (80 bits)
  // Process 5 bytes at a time (40 bits -> 8 base32 chars)
  for (let chunk = 0; chunk < 2; chunk++) {
    const offset = chunk * 5;
    const b0 = rand[offset];
    const b1 = rand[offset + 1];
    const b2 = rand[offset + 2];
    const b3 = rand[offset + 3];
    const b4 = rand[offset + 4];

    str += ENCODING[(b0 >> 3) & 0x1f];
    str += ENCODING[((b0 << 2) | (b1 >> 6)) & 0x1f];
    str += ENCODING[(b1 >> 1) & 0x1f];
    str += ENCODING[((b1 << 4) | (b2 >> 4)) & 0x1f];
    str += ENCODING[((b2 << 1) | (b3 >> 7)) & 0x1f];
    str += ENCODING[(b3 >> 2) & 0x1f];
    str += ENCODING[((b3 << 3) | (b4 >> 5)) & 0x1f];
    str += ENCODING[b4 & 0x1f];
  }

  return str;
}

module.exports = { ulid };
