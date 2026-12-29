// Use the real window on Linux, on a screen and a desktop of its own. It needs:
// Xvfb, openbox, xdotool, xprop, xclip, imagemagick, dbus-daemon, python3-dbus,
// python3-gi, GTK 3, and a Vulkan driver (Mesa has one for a computer without a GPU).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { clean, folder, hemodiff, pdf, root, run, text } from "./run.mjs";

// The static command for servers has no window beside it.
const there = process.platform === "linux" && ["hemodiff-window", "../lib/hemodiff/hemodiff-window"].some((name) => existsSync(join(dirname(hemodiff), name)));
if (!there && process.env.NEEDS_WINDOW) throw new Error(`there is no hemodiff-window for ${hemodiff}`);
const options = { skip: !there, timeout: 60_000 };

// The packages of the distribution are only for its own Python.
const python = process.env.PYTHON ?? "/usr/bin/python3";
const started = [];
let desktop = {};
let portal;

/** Start a program that stays, and wait for its first line of output. */
async function stay(command, args, { env = desktop, fd = 1 } = {}) {
  const child = spawn(command, args, { env: { PATH: process.env.PATH, ...env }, stdio: ["pipe", "pipe", "inherit", fd === 3 ? "pipe" : "ignore"] });
  started.push(child);
  const lines = createInterface({ input: child.stdio[fd] })[Symbol.asyncIterator]();
  const { value } = await lines.next();
  if (value === undefined) throw new Error(`${command} did not start`);
  return { child, lines, value };
}

/** Try until `get` gives a value. */
async function until(what, get) {
  for (let i = 0; i < 80; i += 1) {
    const value = await get();
    if (value) return value;
    await wait(100);
  }
  throw new Error(`no ${what} after 8 seconds`);
}

const x = (command, ...args) => execFileSync(command, args, { env: { PATH: process.env.PATH, ...desktop }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const quiet = (command, ...args) => {
  try {
    return x(command, ...args);
  } catch {
    return "";
  }
};

before(async () => {
  if (!there) return;
  const screen = await stay("Xvfb", ["-displayfd", "3", "-screen", "0", "1600x1000x24"], { env: {}, fd: 3 });
  const bus = await stay("dbus-daemon", ["--session", "--nofork", "--print-address"], { env: {} });
  desktop = { DISPLAY: `:${screen.value}`, DBUS_SESSION_BUS_ADDRESS: bus.value };
  started.push(spawn("openbox", [], { env: { PATH: process.env.PATH, HOME: "/nonexistent", ...desktop }, stdio: "ignore" }));
  await until("window manager", () => quiet("xprop", "-root", "_NET_SUPPORTING_WM_CHECK").includes("#"));
  portal = await stay(python, [join(root, "e2e/portal.py")]);
});

after(() => {
  for (const child of started.reverse()) child.kill();
});

const answer = (order) => portal.child.stdin.write(`${JSON.stringify(order)}\n`);
const request = async () => JSON.parse((await portal.lines.next()).value);
const uri = (path) => pathToFileURL(path).href;

function files(t) {
  const cwd = folder(t);
  writeFileSync(join(cwd, "old.txt"), text("three"));
  writeFileSync(join(cwd, "new.txt"), text("THREE"));
  return { cwd, env: clean(cwd, desktop), read: (name) => readFileSync(join(cwd, name), "utf8") };
}

/** Open the window, and wait until it takes keys and files. */
async function open(t, args, { cwd, env }) {
  const child = spawn(hemodiff, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  child.stderr.setEncoding("utf8").on("data", (data) => (err += data));
  const end = new Promise((done) => child.on("close", done));
  let gone;
  end.then((code) => (gone = code));
  // The window is a child of the command, so stop the two.
  t.after(() => gone === undefined && process.kill(-child.pid));
  const id = await until("window", () => {
    if (gone !== undefined) throw new Error(`hemodiff stopped with ${gone}: ${err}`);
    return quiet("xdotool", "search", "--onlyvisible", "--name", "hemodiff|txt|pdf|b$").split("\n").find((w) => w && quiet("xprop", "-id", w, "XdndAware").includes("(ATOM)"));
  });
  return {
    id,
    /** Press keys. A name that starts with "=" is text to type. */
    async keys(...names) {
      for (const name of names) {
        if (name.startsWith("=")) x("xdotool", "type", name.slice(1));
        else x("xdotool", "key", name);
        await wait(80);
      }
    },
    /** Move the pointer to a place in the window. */
    point: (px, py) => x("xdotool", "mousemove", "--sync", "--window", id, `${px}`, `${py}`),
    /** The mean brightness, from 0 to 1. */
    brightness: () => Number(x("sh", "-c", `import -window ${id} png:- | convert png:- -colorspace Gray -format '%[fx:mean]' info:`)),
    async end() {
      const code = await Promise.race([end, wait(10_000)]);
      if (code === undefined) {
        const picture = join(root, "build/pictures", `${t.name.replaceAll(/\W+/g, "-")}.png`);
        mkdirSync(dirname(picture), { recursive: true });
        x("import", "-window", "root", picture);
        assert.fail(`the window did not close. See ${picture}`);
      }
      return { code, err };
    },
  };
}

test("Linux: copies a change, saves it and closes", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait", "old.txt", "new.txt"], f);
  await w.keys("alt+Down", "alt+Right", "ctrl+s", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("new.txt"), text("three"));
  assert.equal(f.read("old.txt"), text("three"));
});

test("Linux: undo, redo, go to a line, and type", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait", "old.txt", "new.txt"], f);
  await w.keys("alt+Down", "alt+Left", "ctrl+z", "ctrl+y", "ctrl+l", "=2", "Return", "=x", "ctrl+s", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("old.txt"), text("THREE").replace("two", "xtwo"));
});

test("Linux: --open returns while the window is open", options, async (t) => {
  const f = files(t);
  const r = await run(hemodiff, ["--open", "old.txt", "new.txt"], f);
  assert.equal(r.code, 0, r.err);
  const id = await until("window", () => quiet("xdotool", "search", "--onlyvisible", "--name", "old.txt").split("\n")[0]);
  await until("handler", () => quiet("xprop", "-id", id, "XdndAware").includes("(ATOM)"));
  x("xdotool", "key", "ctrl+w");
  await until("end", () => quiet("xdotool", "search", "--onlyvisible", "--name", "old.txt") === "");
});

test("Linux: the key of a menu item changes the option", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait", "old.txt", "new.txt"], f);
  // Swap the sides. Then a copy to the right replaces the text of old.txt.
  await w.keys("ctrl+alt+s", "alt+Down", "alt+Right", "ctrl+s", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("old.txt"), text("THREE"));
});

test("Linux: selects two files in the dialog of the desktop", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait"], f);
  answer({ code: 1 });
  answer({ code: 0, uris: [uri(join(f.cwd, "old.txt")), uri(join(f.cwd, "new.txt"))] });
  await w.keys("ctrl+o");
  assert.equal((await request()).method, "OpenFile");
  await wait(300);
  await w.keys("ctrl+o");
  assert.deepEqual(await request(), { method: "OpenFile", title: "Select files", handle_token: "hemodiff", multiple: 1 });
  await wait(500);
  await w.keys("alt+Down", "alt+Right", "ctrl+s", "ctrl+w", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("new.txt"), text("three"));
});

/** Drag files to a place in the window with the pointer. */
async function drop(w, px, py, ...paths) {
  const drag = await stay(python, [join(root, "e2e/drag.py"), ...paths.map(uri)]);
  const ended = new Promise((done) => drag.child.on("close", done));
  x("xdotool", "mousemove", "--sync", "50", "50");
  x("xdotool", "mousedown", "1");
  for (const step of [60, 70, 90]) x("xdotool", "mousemove", "--sync", `${step}`, `${step}`);
  await wait(200);
  for (let i = 5; i >= 0; i -= 1) {
    w.point(px + i, py + i);
    await wait(60);
  }
  x("xdotool", "mouseup", "1");
  await ended;
  await wait(500);
}

test("Linux: the files that the user drops go to the side under the pointer", options, async (t) => {
  const f = files(t);
  const other = join(f.cwd, "other é 1.txt");
  writeFileSync(other, text("other"));
  const w = await open(t, ["--open", "--wait"], f);
  await drop(w, 900, 250, join(f.cwd, "new.txt"));
  await drop(w, 300, 250, other);
  // The comparison opens when it has the two sides.
  await w.keys("alt+Down", "alt+Right", "ctrl+s", "ctrl+w", "Escape", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("new.txt"), text("other"));
  assert.equal(readFileSync(other, "utf8"), text("other"));
});

test("Linux: the window follows the look of the desktop", options, async (t) => {
  const f = files(t);
  mkdirSync(join(f.cwd, ".config/hemodiff"), { recursive: true });
  writeFileSync(join(f.cwd, ".config/hemodiff/settings"), "look = system\n");
  answer({ look: 2 });
  await wait(200);
  const w = await open(t, ["--open", "--wait", "old.txt", "new.txt"], f);
  await until("light window", () => w.brightness() > 0.6);
  answer({ look: 1 });
  await until("dark window", () => w.brightness() < 0.4);
  await w.keys("ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
});

test("Linux: opens the line in the editor of the user", options, async (t) => {
  const f = files(t);
  const bin = join(f.cwd, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "code"), `#!/bin/sh\necho "$@" > "${f.cwd}/args"\n`);
  chmodSync(join(bin, "code"), 0o755);
  f.env.PATH = `${bin}:${f.env.PATH}`;
  const w = await open(t, ["--open", "--wait", "old.txt", "new.txt"], f);
  await w.keys("alt+Down", "ctrl+alt+o");
  await until("editor", () => existsSync(join(f.cwd, "args")) && f.read("args").endsWith("\n"));
  assert.equal(f.read("args"), `--goto ${join(f.cwd, "old.txt")}:3\n`);
  await w.keys("ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
});

test("Linux: a merge asks for the place of its result", options, async (t) => {
  const f = files(t);
  writeFileSync(join(f.cwd, "base.txt"), text("base"));
  writeFileSync(join(f.cwd, "new.txt"), text("base").replace("five", "FIVE"));
  const w = await open(t, ["--open", "--wait"], f);
  answer({ code: 0, uris: ["old.txt", "base.txt", "new.txt"].map((name) => uri(join(f.cwd, name))) });
  answer({ code: 0, uris: [uri(join(f.cwd, "result.txt"))] });
  await w.keys("ctrl+o");
  await request();
  await wait(500);
  await w.keys("Return");
  assert.deepEqual(await request(), { method: "SaveFile", title: "Save the result of the merge", handle_token: "hemodiff", current_name: "base.txt", current_folder: f.cwd });
  await wait(500);
  await w.keys("ctrl+s", "ctrl+w", "Escape", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("result.txt"), text("three").replace("five", "FIVE"));
});

test("Linux: takes files that the user copied in a file manager", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait"], f);
  const copy = spawn("xclip", ["-selection", "clipboard", "-quiet"], { env: { PATH: process.env.PATH, ...desktop }, stdio: ["pipe", "ignore", "ignore"] });
  started.push(copy);
  const paths = `${join(f.cwd, "old.txt")}\n${join(f.cwd, "new.txt")}`;
  copy.stdin.end(paths);
  await until("file paths on the clipboard", () => quiet("xclip", "-selection", "clipboard", "-out") === paths);
  await w.keys("ctrl+v");
  await until("comparison of the pasted files", () => {
    const title = quiet("xdotool", "getwindowname", w.id);
    return title.includes("old.txt") && title.includes("new.txt");
  });
  await w.keys("alt+Down", "alt+Right", "ctrl+s");
  await until("saved change in new.txt", () => f.read("new.txt") === text("three"));
  await w.keys("ctrl+w", "Escape", "ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
  assert.equal(f.read("new.txt"), text("three"));
});

test("Linux: a copy in a list of files moves the old file to the Trash", options, async (t) => {
  // The Trash does not take files of a temporary file system.
  const cwd = mkdtempSync(join(homedir(), ".hemodiff-e2e-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [side, word] of [["a", "three"], ["b", "THREE"]]) {
    mkdirSync(join(cwd, side));
    writeFileSync(join(cwd, side, "f.txt"), text(word));
  }
  const w = await open(t, ["--open", "--wait", "a", "b"], { cwd, env: clean(cwd, desktop) });
  await w.keys("alt+Right");
  await until("copy", () => readFileSync(join(cwd, "b/f.txt"), "utf8") === text("three"));
  assert.equal(readFileSync(join(cwd, ".local/share/Trash/files/f.txt"), "utf8"), text("THREE"));
  await w.keys("ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
});

test("Linux: selects a font from the list", options, async (t) => {
  const f = files(t);
  const w = await open(t, ["--open", "--wait", "--settings", "old.txt", "new.txt"], f);
  w.point(1175, 193);
  x("xdotool", "click", "1");
  await wait(500);
  // The first font below "System".
  w.point(1040, 121);
  x("xdotool", "click", "1");
  await until("font", () => /^font = \S/m.test(existsSync(join(f.cwd, ".config/hemodiff/settings")) ? f.read(".config/hemodiff/settings") : ""));
  await w.keys("ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
});

test("Linux: shows the pages of PDF files", options, async (t) => {
  const f = files(t);
  writeFileSync(join(f.cwd, "a.pdf"), pdf("12 units"));
  writeFileSync(join(f.cwd, "b.pdf"), pdf("14 units"));
  const w = await open(t, ["--open", "--wait", "a.pdf", "b.pdf"], f);
  assert.ok(w.brightness() < 0.3);
  await w.keys("ctrl+alt+e");
  // The pages are white.
  await until("pages", () => w.brightness() > 0.5);
  await w.keys("ctrl+w");
  assert.deepEqual(await w.end(), { code: 0, err: "" });
});
