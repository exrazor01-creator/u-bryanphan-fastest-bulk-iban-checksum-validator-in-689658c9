// Fastest Bulk IBAN Checksum Validator in Node.
//
// One byte-level pass over the input Buffer, no strings, no big
// integers, one read and one write.
//
// A 256-entry table maps each byte to its checksum value (digit 0-9,
// letter A-Z/a-z 10-35), 36 for space (stripped), 37 for LF and 38 for
// anything else (punctuation, non-ASCII UTF-8 bytes, ...), which can
// never match the pattern. The mod-97 remainder is kept pre-multiplied
// as state = rem * 36, so folding one character is a single lookup in
// a 97x36 transition table: state = NEXT[state + value], where NEXT
// encodes (rem * 10 + digit) % 97 for digits and
// (rem * 100 + letter) % 97 for letters, again times 36. No division
// or modulo runs per character.
//
// Each line is scanned in two phases. The head phase collects the
// first four non-space characters, checking the two leading letters
// and two check digits, and holds their values aside. The tail phase
// folds every further character into the state as it streams past;
// at end of line the four head values are folded in, which is the
// brief's "move the first 4 to the end" rearrangement. Lines known
// invalid early (bad character, letter in the check digits) skip the
// rest of the line with Buffer.indexOf(LF), a native memchr; the
// country code is already known by then, or stays XX when fewer than
// two leading letters were seen (including a lone letter). Over-long
// tails keep folding harmlessly and fail the length check at the end.
// Answers are written byte by byte into a preallocated Buffer.
//
// Benchmarked on the public p1-practice example (~95k lines, 2.7 MB),
// median in-process time: per-character modulo 26 ms, separate
// digit/letter transition tables 21 ms, unified table 15 ms, this
// pre-multiplied-state form 14 ms. Digit chunking, writeUInt32LE
// output, per-line indexOf and an unrolled head were all slower.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// byte -> 0-35 checksum value, 36 space, 37 LF, 38 invalid
const U = new Uint8Array(256).fill(38);
U[10] = 37;
U[32] = 36;
for (let d = 0; d < 10; d++) U[48 + d] = d;
for (let c = 0; c < 26; c++) {
  U[65 + c] = 10 + c;
  U[97 + c] = 10 + c;
}

// NEXT[rem * 36 + value] = nextRem * 36
const NEXT = new Uint16Array(97 * 36);
for (let r = 0; r < 97; r++) {
  for (let d = 0; d < 10; d++) NEXT[r * 36 + d] = ((r * 10 + d) % 97) * 36;
  for (let c = 0; c < 26; c++) NEXT[r * 36 + 10 + c] = ((r * 100 + 10 + c) % 97) * 36;
}

let out = Buffer.allocUnsafe(n > 1024 ? n : 1024);
let o = 0;
let i = 0;

while (i < n) {
  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger);
    out = bigger;
  }
  let cc0 = 88; // 'X'
  let cc1 = 88;
  let state = 0; // rem * 36
  let bad = false;
  let tail = 0; // non-space characters after the first four
  let head = 0; // head characters collected (0-4)
  let h0 = 0;
  let h1 = 0;
  let h2 = 0;
  let h3 = 0;

  // Head: two letters, then two check digits.
  while (i < n && head < 4) {
    const v = U[buf[i++]];
    if (v === 37) break; // LF
    if (v === 36) continue; // space
    if (head === 0) {
      if (v < 10 || v > 35) { bad = true; break; }
      cc0 = 55 + v; // 10 -> 'A'
      h0 = v;
    } else if (head === 1) {
      if (v < 10 || v > 35) { bad = true; cc0 = 88; break; }
      cc1 = 55 + v;
      h1 = v;
    } else if (head === 2) {
      if (v > 9) { bad = true; break; }
      h2 = v;
    } else {
      if (v > 9) { bad = true; break; }
      h3 = v;
    }
    head++;
  }

  // Tail: fold each character into the remainder.
  if (!bad && head === 4) {
    while (i < n) {
      const v = U[buf[i++]];
      if (v < 36) {
        state = NEXT[state + v];
        tail++;
      } else if (v === 36) {
        continue; // space
      } else if (v === 37) {
        break; // LF
      } else {
        bad = true;
        break;
      }
    }
  }

  if (bad) {
    // Skip the rest of the line; the answer is already decided.
    const lf = buf.indexOf(10, i);
    i = lf === -1 ? n : lf + 1;
  }

  let valid = false;
  if (!bad && head === 4 && tail >= 11 && tail <= 30) {
    // Total length 15-34. Fold the held-back first four characters.
    state = NEXT[state + h0];
    state = NEXT[state + h1];
    state = NEXT[state + h2];
    state = NEXT[state + h3];
    valid = state === 36; // rem === 1
  } else if (head < 2) {
    cc0 = 88;
    cc1 = 88;
  }

  out[o++] = cc0;
  out[o++] = cc1;
  out[o++] = 32; // ' '
  if (valid) {
    out[o++] = 86; // V
    out[o++] = 65; // A
    out[o++] = 76; // L
    out[o++] = 73; // I
    out[o++] = 68; // D
  } else {
    out[o++] = 73; // I
    out[o++] = 78; // N
    out[o++] = 86; // V
    out[o++] = 65; // A
    out[o++] = 76; // L
    out[o++] = 73; // I
    out[o++] = 68; // D
  }
  out[o++] = 10;
}

writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out.subarray(0, o));
