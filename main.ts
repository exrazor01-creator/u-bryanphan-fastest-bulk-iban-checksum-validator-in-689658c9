// Fastest Bulk IBAN Checksum Validator in Node.
//
// One byte-level pass over the input Buffer. A 256-entry table maps each
// byte to its checksum value (digit 0-9, letter A-Z/a-z 10-35), -2 for
// space (stripped), -3 for LF (line end) and -1 for anything else
// (punctuation, non-ASCII UTF-8 bytes, ...), which can never match the
// pattern. The mod-97 remainder is folded incrementally over the tail
// (characters from position 4 on) as they stream past; the first four
// characters are held aside and folded in at end of line, which is the
// brief's "move the first 4 to the end" rearrangement without building
// any string or big integer. As soon as a line is known invalid (bad
// character, letter in the check digits, a 35th character) the rest of
// the line is skipped with Buffer.indexOf(LF), a native memchr; the
// country code is already known by then, or stays XX when fewer than
// two leading letters were seen. Answers are written byte by byte into
// a preallocated Buffer: one read, one write.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// byte -> value: -3 LF, -2 space, -1 invalid, 0-9 digit, 10-35 letter
const T = new Int8Array(256).fill(-1);
T[10] = -3;
T[32] = -2;
for (let d = 0; d < 10; d++) T[48 + d] = d;
for (let c = 0; c < 26; c++) {
  T[65 + c] = 10 + c;
  T[97 + c] = 10 + c;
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
  let pos = 0; // non-space characters seen on this line
  let cc0 = 88; // 'X'
  let cc1 = 88;
  let h0 = 0;
  let h1 = 0;
  let h2 = 0;
  let h3 = 0;
  let rem = 0;
  let bad = false;

  while (i < n) {
    const v = T[buf[i++]];
    if (v === -3) break; // LF: end of line
    if (v === -2) continue; // space: stripped
    if (pos === 0) {
      if (v < 10) { bad = true; break; } // first char not a letter -> XX
      cc0 = 55 + v; // 10 -> 'A'
      h0 = v;
    } else if (pos === 1) {
      if (v < 10) { bad = true; cc0 = 88; break; } // -> XX
      cc1 = 55 + v;
      h1 = v;
    } else if (pos === 2) {
      if (v < 0 || v > 9) { bad = true; break; } // check digits must be digits
      h2 = v;
    } else if (pos === 3) {
      if (v < 0 || v > 9) { bad = true; break; }
      h3 = v;
    } else if (pos === 34 || v < 0) {
      bad = true; // 35th character, or a character outside [A-Z0-9]
      break;
    } else if (v < 10) {
      rem = (rem * 10 + v) % 97;
    } else {
      rem = (rem * 100 + v) % 97;
    }
    pos++;
  }

  if (bad) {
    // Skip the rest of the line; the answer is already decided.
    const lf = buf.indexOf(10, i);
    i = lf === -1 ? n : lf + 1;
  }

  let valid = false;
  if (!bad && pos >= 15) {
    // Fold the held-back first four characters: CC (letters, two
    // digits each) then the two check digits.
    rem = (rem * 100 + h0) % 97;
    rem = (rem * 100 + h1) % 97;
    rem = (rem * 10 + h2) % 97;
    rem = (rem * 10 + h3) % 97;
    valid = rem === 1;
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
