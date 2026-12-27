// Use the real window: copy a change, save, and read the file from the disk.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { clean, folder, git, hemodiff, mac, root, run, text } from "./run.mjs";

const driver = join(root, "build/e2e-driver.dylib");
const options = { skip: !mac, timeout: 60_000 };
const timeout = 30_000;

// Only one window has the focus, so the test runs on one computer wait for each
// other. The port is the lock: macOS releases it when a run stops, also after a
// crash.
const PORT = 47_613;
const lock = createServer();
const listen = () =>
  new Promise((resolve, reject) => {
    const failed = (error) => (error.code === "EADDRINUSE" ? resolve(false) : reject(error));
    lock.once("error", failed);
    lock.listen(PORT, "127.0.0.1", () => {
      lock.off("error", failed);
      resolve(true);
    });
  });

before(async () => {
  if (!mac) return;
  const end = Date.now() + 10 * 60_000;
  while (!(await listen())) {
    if (Date.now() > end) throw new Error(`a different run of these tests had the window for 10 minutes. See: lsof -i :${PORT}`);
    await wait(1000);
  }
  execFileSync("clang", ["-dynamiclib", "-fobjc-arc", "-framework", "AppKit", "-o", driver, join(root, "e2e/driver.m")]);
});

after(() => lock.close());

function setup(t, keys) {
  const cwd = folder(t);
  writeFileSync(join(cwd, "old.txt"), text("three"));
  writeFileSync(join(cwd, "new.txt"), text("THREE"));
  const env = clean(cwd, { DYLD_INSERT_LIBRARIES: driver, HEMODIFF_KEYS: keys });
  return { cwd, env, read: (name) => readFileSync(join(cwd, name), "utf8") };
}

test("copies a change, saves it and closes", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+right cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("new.txt"), text("three"));
  assert.equal(read("old.txt"), text("three"));
});

// The undo test below needs this copy to work. Without this test, it passes also if the copy does nothing.
test("copies a change to the left and saves it", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+left cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("old.txt"), text("THREE"));
  assert.equal(read("new.txt"), text("THREE"));
});

test("undo takes the copy back", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+left cmd+s cmd+z cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("old.txt"), text("three"));
});

test("swaps the sides and keeps unsaved text", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down x alt+cmd+s alt+cmd+right cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  // The x is in the old text. After the swap that text is on the right, and gets the new text.
  assert.equal(read("old.txt"), text("THREE"));
  assert.equal(read("new.txt"), text("THREE"));
});

test("goes to a line and types there", options, async (t) => {
  const { cwd, env, read } = setup(t, "cmd+l 2 enter x cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  const lines = text("three").split("\n");
  lines[1] = `x${lines[1]}`;
  assert.equal(read("old.txt"), lines.join("\n"));
});

test("hides equal lines, and the caret goes over them", options, async (t) => {
  // The changes are at lines 11 and 41. Lines 15 to 37 are one row.
  const { cwd, env, read } = setup(t, "alt+cmd+u down down down down x cmd+s cmd+w");
  const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
  const file = (word) => lines.map((line, i) => (i === 10 || i === 40 ? word : line)).join("\n");
  writeFileSync(join(cwd, "old.txt"), file("old"));
  writeFileSync(join(cwd, "new.txt"), file("new"));
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
  assert.equal(read("old.txt"), file("old").replace("line 38", "xline 38"));
});

test("shows the values of data files, and saves the text", options, async (t) => {
  const { cwd, env, read } = setup(t, "x alt+cmd+e x alt+cmd+down cmd+s cmd+w");
  writeFileSync(join(cwd, "new.yml"), "a: 2\nb: 3\n");
  writeFileSync(join(cwd, "old.yml"), "1: 2\nb: 1\n");
  const r = await run(hemodiff, ["--open", "--wait", "old.yml", "new.yml"], { cwd, env, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
  // The first x goes in the text. The second x is in the read-only view.
  assert.equal(read("old.yml"), "x1: 2\nb: 1\n");
});

test("opens tables as tables, and edits their text", options, async (t) => {
  // A key in the table changes nothing. After alt+cmd+e the keys go to the text.
  const { cwd, env, read } = setup(t, "x alt+cmd+e x cmd+s cmd+w");
  writeFileSync(join(cwd, "a.csv"), "name,n\nAda,1\n");
  writeFileSync(join(cwd, "b.csv"), "name,n\nAda,2\n");
  const r = await run(hemodiff, ["--open", "--wait", "a.csv", "b.csv"], { cwd, env, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
  assert.equal(read("a.csv"), "name,n\nxAda,1\n");
});

test("--open returns while the window is open", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+right cmd+s cmd+w");
  const r = await run(hemodiff, ["--open", "old.txt", "new.txt"], { cwd, env });
  assert.equal(r.code, 0, r.err);
  // The command is back before the window did its work.
  assert.equal(read("new.txt"), text("THREE"));
  for (let i = 0; i < 100 && read("new.txt") !== text("three"); i += 1) await wait(200);
  assert.equal(read("new.txt"), text("three"));
  // Give the window time to close before its folder goes away.
  await wait(1000);
});

test("shows standard input after the command returns, and removes its copy", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+right cmd+s cmd+w");
  const store = join(cwd, "store");
  mkdirSync(store);
  const r = await run(hemodiff, ["--open", "-", "new.txt"], { cwd, env: { ...env, TMPDIR: store }, input: text("three") });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
  for (let i = 0; i < 100 && read("new.txt") !== text("three"); i += 1) await wait(200);
  assert.equal(read("new.txt"), text("three"));
  await wait(1000);
  assert.deepEqual(readdirSync(store).filter((name) => name.includes("hemodiff")), []);
});

test("shows the output of two commands", options, async (t) => {
  // Nobody can save these texts, so the keys change nothing.
  const { cwd, env } = setup(t, "x alt+cmd+down alt+cmd+right cmd+s cmd+w");
  const r = await run("bash", ["-c", `DYLD_INSERT_LIBRARIES='${driver}' '${hemodiff}' --open --wait <(cat old.txt) <(cat new.txt)`], { cwd, env: { ...env, DYLD_INSERT_LIBRARIES: "" }, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
});

test("opens the line of a change in the editor", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+down alt+cmd+o cmd+w");
  const own = join(cwd, "Library/Application Support/hemodiff");
  const editor = join(cwd, "my editor");
  mkdirSync(own, { recursive: true });
  writeFileSync(editor, `#!/bin/sh\nprintf '%s\\n' "$@" > "$HOME/sent"\n`, { mode: 0o755 });
  writeFileSync(join(own, "settings"), `editor = ${editor}\n`);
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  const sent = () => (existsSync(join(cwd, "sent")) ? read("sent") : "");
  // macOS can check a new command for some seconds before it starts.
  for (let i = 0; i < 200 && sent().split("\n").length < 3; i += 1) await wait(100);
  assert.equal(sent().split("\n").length, 3, `the editor got ${JSON.stringify(sent())}. The folder has ${readdirSync(cwd).join(", ")}\n${r.err}`);
  const [path, line] = sent().split("\n");
  assert.equal(realpathSync(path), realpathSync(join(cwd, "old.txt")));
  assert.equal(line, String(text("three").split("\n").indexOf("three") + 1));
});

test("shows two images in each view, and closes", options, async (t) => {
  const { cwd, env } = setup(t, "1 2 right 4 space 3 alt+cmd+down cmd+plus cmd+plus alt+cmd+down up cmd+w");
  const images = ["before.png", "after.png"].map((name) => join(root, "docs/demo/images", name));
  const r = await run(hemodiff, ["--open", "--wait", ...images], { cwd, env, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
});

test("the page for Git changes nothing without a click", options, async (t) => {
  const { cwd, env } = setup(t, "esc cmd+w");
  const r = await run(hemodiff, ["--start", "--setup-page"], { cwd, env, timeout });
  assert.deepEqual(r, { code: 0, out: "", err: "" });
  assert.ok(!existsSync(join(cwd, ".gitconfig")));
});

test("the staged changes are read-only in the window", options, async (t) => {
  const { cwd, env, read } = setup(t, "alt+cmd+right enter alt+cmd+left cmd+s cmd+w cmd+w");
  await git(cwd, env, "init", "-q", "-b", "main");
  await git(cwd, env, "add", "old.txt");
  await git(cwd, env, "commit", "-qm", "one");
  writeFileSync(join(cwd, "old.txt"), text("staged"));
  await git(cwd, env, "add", "old.txt");
  writeFileSync(join(cwd, "old.txt"), text("disk"));
  const r = await run(hemodiff, ["--open", "--wait", "--git", "--staged"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("old.txt"), text("disk"));
  assert.match(await git(cwd, env, "diff", "--cached"), /^\+staged$/m);
});

test("the list shows an edit of another program within a second", options, async (t) => {
  const { cwd, env, read } = setup(t, "@go alt+cmd+right cmd+w");
  for (const side of ["a", "b"]) {
    mkdirSync(join(cwd, side));
    writeFileSync(join(cwd, side, "x.txt"), text("three"));
  }
  const done = run(hemodiff, ["--open", "--wait", "a", "b"], { cwd, env, timeout });
  await wait(3000);
  writeFileSync(join(cwd, "b/x.txt"), text("agent"));
  await wait(1000);
  writeFileSync(join(cwd, "go"), "");
  const r = await done;
  assert.equal(r.code, 0, r.err);
  // The key copies the file only if the list has it.
  assert.equal(read("b/x.txt"), text("three"));
});

test("copies a folder after the list of its changes", options, async (t) => {
  // The first file has the selection, so one step up is its folder.
  const { cwd, env, read } = setup(t, "up alt+cmd+right enter cmd+w");
  for (const side of ["a", "b"]) mkdirSync(join(cwd, side, "src"), { recursive: true });
  writeFileSync(join(cwd, "a/src/edit.txt"), text("three"));
  writeFileSync(join(cwd, "b/src/edit.txt"), text("agent"));
  writeFileSync(join(cwd, "a/src/new.txt"), "new\n");
  writeFileSync(join(cwd, "b/src/old.txt"), "1\n2\n");
  // The two names are one file on a disk of macOS.
  writeFileSync(join(cwd, "a/src/Case.txt"), text("case"));
  writeFileSync(join(cwd, "b/src/case.txt"), text("case"));
  const r = await run(hemodiff, ["--open", "--wait", "a", "b"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("b/src/edit.txt"), text("three"));
  assert.deepEqual(readdirSync(join(cwd, "b/src")).sort(), ["Case.txt", "edit.txt", "new.txt"]);
});

test("git mergetool resolves a conflict in the window", options, async (t) => {
  const { cwd, read } = setup(t, "");
  const env = clean(cwd);
  const commit = async (word) => {
    writeFileSync(join(cwd, "word.txt"), text(word));
    await git(cwd, env, "add", "word.txt");
    await git(cwd, env, "commit", "-qm", word);
  };
  await git(cwd, env, "init", "-q");
  await commit("base");
  await git(cwd, env, "switch", "-qc", "side");
  await commit("theirs");
  await git(cwd, env, "switch", "-q", "-");
  await commit("mine");
  assert.equal((await run("git", ["merge", "side"], { cwd, env })).code, 1);

  // macOS removes DYLD variables from Git and the shell, so the tool sets them.
  const start = `DYLD_INSERT_LIBRARIES='${driver}' HEMODIFF_KEYS='alt+cmd+down alt+cmd+left cmd+s cmd+w'`;
  const tool = `${start} '${hemodiff}' --open --wait -o "$MERGED" "$LOCAL" "$BASE" "$REMOTE"`;
  await git(cwd, env, "config", "mergetool.hemodiff.cmd", tool);
  await git(cwd, env, "config", "mergetool.hemodiff.trustExitCode", "true");
  const r = await run("git", ["mergetool", "-y", "--tool=hemodiff"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("word.txt"), text("theirs"));
  assert.equal(await git(cwd, env, "ls-files", "-u"), "");
});

test("the service in Finder compares two files", options, async (t) => {
  // The first ⌘W goes back to the start screen, and the second one closes the window.
  const { cwd, env, read } = setup(t, "service:old.txt,new.txt alt+cmd+down alt+cmd+right cmd+s cmd+w cmd+w");
  const r = await run(hemodiff, ["--start"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  assert.equal(read("new.txt"), text("three"));
});

test("the app menu shows the version", options, async (t) => {
  const { cwd, env, read } = setup(t, "menu:0 >about cmd+w");
  const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env, timeout });
  assert.equal(r.code, 0, r.err);
  const { out } = await run(hemodiff, ["--version"], { cwd, env: clean(cwd) });
  const about = read("about");
  assert.ok(about.includes(out.trim().split(" ")[1]), about);
  assert.match(about, /Written in Blood/);
  assert.match(about, /GPL-3\.0 license/);
});

for (const [release, words] of [
  ["0", /cannot reach GitHub/],
  ["404", /There is no release yet/],
  ["200 v0.0.0", /hemodiff is up to date/],
  ["200 v99.1.0", /hemodiff 99\.1\.0 is available/],
]) {
  test(`a check for updates with the answer "${release}"`, options, async (t) => {
    const { cwd, env, read } = setup(t, "menu:1 >notice cmd+w");
    const r = await run(hemodiff, ["--open", "--wait", "old.txt", "new.txt"], { cwd, env: { ...env, HEMODIFF_RELEASE: release }, timeout });
    assert.equal(r.code, 0, r.err);
    assert.match(read("notice"), words);
  });
}
