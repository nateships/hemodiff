// Draw the main screens and compare them with the approved pictures in
// e2e/pictures. `mise run e2e:approve` replaces the approved pictures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { clean, folder, hemodiff, mac, root, run } from "./run.mjs";

const approved = join(root, "e2e/pictures");
const drawn = join(root, "build/pictures");
const demo = join(root, "docs/demo");

// macOS can draw the edges of letters in a different way after an update. A
// pixel counts only if a color is more than STEP away, and a picture fails only
// if more than SHARE of its pixels count.
const STEP = 48;
const SHARE = 0.002;

const screens = {
  // The settings are next to a comparison, so this picture shows both.
  settings: ["--settings", "old/transfusion.py", "new/transfusion.py"],
  folders: ["old", "new"],
  // What a copy of all the files to the right changes.
  plan: ["--plan", "old", "new"],
  merge: ["-o", "bank.toml", "merge/ours/bank.toml", "merge/base/bank.toml", "merge/theirs/bank.toml"],
  // The pointer is on a cell that is not in the right image.
  images: ["--pointer", "305", "427", "images/before.png", "images/after.png"],
  wipe: ["--view", "wipe", "images/before.png", "images/after.png"],
  changes: ["--view", "changes", "images/before.png", "images/after.png"],
  blink: ["--view", "blink", "images/before.png", "images/after.png"],
  meaning: ["--by-meaning", "data/ward.json", "data/ward.yml"],
  table: ["data/donors-old.csv", "data/donors-new.csv"],
  // The panel for the columns is next to a table with rules.
  columns: ["--columns", "--key", "donor", "--skip-column", "city", "data/donors-old.csv", "data/donors-new.csv"],
  hex: ["../../e2e/bytes/old.bin", "../../e2e/bytes/new.bin"],
  start: ["--start"],
  collapse: ["old/transfusion.py", "new/transfusion.py"],
  invisibles: ["old/transfusion.py", "new/transfusion.py"],
};

// More settings for a screen.
const more = { collapse: "collapse = true\n", invisibles: "invisibles = all\n" };

if (mac) {
  rmSync(drawn, { recursive: true, force: true });
  mkdirSync(drawn, { recursive: true });
}

for (const look of ["dark", "light"]) {
  for (const [screen, args] of Object.entries(screens)) {
    const name = `${screen}-${look}.png`;
    test(`${screen} in the ${look} look`, { skip: !mac }, async (t) => {
      const home = folder(t);
      const own = join(home, "Library/Application Support/hemodiff");
      mkdirSync(own, { recursive: true });
      writeFileSync(join(own, "settings"), `look = ${look}\n${more[screen] ?? ""}`);
      const large = join(home, "large.png");
      const r = await run(hemodiff, ["--screenshot", large, ...args], { cwd: demo, env: clean(home), timeout: 30_000 });
      assert.equal(r.code, 0, r.err);
      // Half the size keeps the repository small and the letters readable.
      const { w } = pixels(large, home);
      const now = join(drawn, name);
      execFileSync("sips", ["--resampleWidth", String(w / 2), large, "--out", now], { stdio: "ignore" });
      if (process.env.APPROVE) return copyFileSync(now, join(approved, name));
      assert.ok(existsSync(join(approved, name)), `${name} has no approved picture`);
      const share = difference(pixels(join(approved, name), home), pixels(now, home));
      t.diagnostic(`${(share * 100).toFixed(3)}% of the pixels differ`);
      assert.ok(share <= SHARE, `${(share * 100).toFixed(2)}% of ${name} differs. The new picture is build/pictures/${name}`);
    });
  }
}

/** Read the pixels of a picture. sips changes it to BMP, which has no compression. */
function pixels(path, dir) {
  const bmp = join(dir, "pixels.bmp");
  execFileSync("sips", ["-s", "format", "bmp", path, "--out", bmp], { stdio: "ignore" });
  const data = readFileSync(bmp);
  const w = data.readInt32LE(18);
  const h = Math.abs(data.readInt32LE(22));
  const size = data.readUInt16LE(28) / 8;
  return { w, h, size, row: Math.ceil((w * size) / 4) * 4, data: data.subarray(data.readUInt32LE(10)) };
}

/** The share of the pixels that are not the same, from 0 to 1. */
function difference(a, b) {
  if (a.w !== b.w || a.h !== b.h) return 1;
  let count = 0;
  for (let y = 0; y < a.h; y += 1) {
    for (let x = 0; x < a.w; x += 1) {
      const i = y * a.row + x * a.size;
      const j = y * b.row + x * b.size;
      if ([0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[j + c]) > STEP)) count += 1;
    }
  }
  return count / (a.w * a.h);
}
