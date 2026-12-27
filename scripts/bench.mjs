// Time hemodiff and other diff tools on the same large inputs, and compare its
// merges with the merges of Git. `mise run bench` runs
// this script with pinned tools and writes docs/components/bench.json, which
// the site shows.
//
// The rules:
// - Each tool gets the same two files or folders. hyperfine starts it without a shell.
// - The output goes to a pipe. GNU diff does less work when the output is
//   /dev/null.
// - git is the binary itself. /usr/bin/git first looks for Xcode, which costs
//   time that is not part of git.
// - There is one round for each tool, and each round starts with a different
//   tool. The time is the median of the runs of all the rounds.
// - The output of each line diff must change the old text into the new text.
// - For folders, each line diff shows the content of new and deleted files, and
//   git does not look for renamed files.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const cache = join(root, "build/bench-cache");
// Spotlight does not index a folder with this suffix, so it does not disturb the times.
const dir = join(root, "build/bench.noindex");
rmSync(dir, { recursive: true, force: true });
for (const path of [cache, dir]) mkdirSync(path, { recursive: true });

const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8" }).trim();

const git = run("xcrun", "--find", "git");
// delta starts git, so it must also find the binary itself.
process.env.PATH = `${dirname(git)}:${process.env.PATH}`;
// No personal configuration.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_SYSTEM = "/dev/null";

const which = (name) => run("which", name);
const version = (path) => run(path, "--version").match(/\d+(\.\d+)+/)[0];

const hemodiff = join(root, "build/hemodiff");
const macos = run("sw_vers", "-productVersion");
const tools = [
  { name: "hemodiff", path: hemodiff, args: [], line: true },
  { name: "GNU diff", path: which("diff"), args: ["-u"], tree: ["-ruN"], line: true },
  { name: "git diff", path: git, args: ["diff", "--no-index"], tree: ["diff", "--no-index", "--no-renames"], strip: 2, line: true },
  { name: "Apple diff", path: "/usr/bin/diff", args: ["-u"], tree: ["-ruN"], line: true, version: `macOS ${macos}` },
  { name: "delta", path: which("delta"), args: ["--paging", "never", "--no-gitconfig"] },
  { name: "difftastic", path: which("difft"), args: [] },
];

// A generator with a fixed seed (mulberry32), so each run makes the same files.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each input starts the generator again, so it does not depend on the others.
let next = random(1);
const below = (n) => Math.floor(next() * n);
const pick = (list) => list[below(list.length)];

// Python source with `count` lines.
function source(count) {
  const verbs = ["read", "write", "open", "close", "merge", "split", "parse", "scan", "count", "find"];
  const nouns = ["line", "block", "file", "edge", "node", "word", "range", "chunk", "state", "index"];
  const word = () => `${pick(verbs)}_${pick(nouns)}`;

  const lines = [];
  while (lines.length < count) {
    const [a, b] = [word(), word()];
    lines.push(`def ${word()}_${below(count)}(${a}, ${b}):`);
    for (let i = 3 + below(9); i > 0; i--) {
      lines.push(
        pick([
          `    ${a} = ${word()}(${b}, ${below(1000)})`,
          `    if ${a} > ${below(100)}:`,
          `        return ${b}`,
          `    ${b} += ${below(100)}`,
          "    pass",
        ]),
      );
    }
    lines.push(`    return ${a}`, "", "");
  }
  lines.length = count;
  return lines;
}

// Change a `share` of the lines: one third each is edited, deleted, or gets a
// new line after it.
function edit(lines, share) {
  return lines.flatMap((line) => {
    if (next() >= share) return [line];
    return pick([[`${line}  # changed`], [], [line, `    added = ${below(1000000)}`]]);
  });
}

const write = (path, lines) => writeFileSync(path, `${lines.join("\n")}\n`);

function twoFiles(name, count, share) {
  next = random(1);
  const old = source(count);
  write(`${name}-old.py`, old);
  write(`${name}-new.py`, edit(old, share));
  return [`${name}-old.py`, `${name}-new.py`];
}

// Two folders with 5,000 files of 200 lines. 5% of the files have changes in 5%
// of their lines, 1% are deleted and 1% are new.
function twoFolders() {
  next = random(1);
  for (let i = 0; i < 5000; i++) {
    const folder = `package_${i % 100}`;
    const lines = source(200);
    const kind = next();
    for (const side of ["folders-old", "folders-new"]) {
      if (i < 100) mkdirSync(join(side, folder), { recursive: true });
      if (kind < 0.01 && side === "folders-new") continue;
      if (kind >= 0.01 && kind < 0.02 && side === "folders-old") continue;
      const changed = kind >= 0.02 && kind < 0.07 && side === "folders-new";
      write(join(side, folder, `module_${i}.py`), changed ? edit(lines, 0.05) : lines);
    }
  }
  return ["folders-old", "folders-new"];
}

// The source of two releases of Python, from python.org.
function pythonReleases() {
  return Object.entries({
    "3.13.0": "086de5882e3cb310d4dca48457522e2e48018ecd43da9cdf827f6a0759efb07d",
    "3.14.0": "2299dae542d395ce3883aca00d3c910307cd68e0b2f7336098c8e7b7eee9f3e9",
  }).map(([release, sum]) => {
    const archive = join(cache, `Python-${release}.tar.xz`);
    if (!existsSync(archive)) {
      run("curl", "-fsSL", "-o", archive, `https://www.python.org/ftp/python/${release}/Python-${release}.tar.xz`);
    }
    if (createHash("sha256").update(readFileSync(archive)).digest("hex") !== sum) {
      throw new Error(`${archive} is not the release that this script knows`);
    }
    run("tar", "xf", archive);
    return `Python-${release}`;
  });
}

// The files that a text diff can show: not empty, not binary and not PDF.
// hemodiff shows the text of a PDF, and that is not a patch.
function texts(folder) {
  const found = new Map();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith(".pdf")) continue;
    const path = join(entry.parentPath, entry.name);
    const data = readFileSync(path);
    if (data.length > 0 && !data.subarray(0, 8192).includes(0)) found.set(path.slice(folder.length), data);
  }
  return found;
}

// Apply the output of a line diff to the old text. The result must be the new text.
function check(tool, args, [before, after], folders) {
  const { stdout } = spawnSync(tool.path, [...args, before, after], { maxBuffer: 1 << 30 });
  rmSync("patched", { recursive: true, force: true });
  cpSync(before, "patched", { recursive: true });
  const options = folders ? ["-s", "-E", "-f", "-d", "patched", `-p${tool.strip ?? 1}`] : ["-s", "patched"];
  const { status } = spawnSync("patch", options, { input: stdout });
  let same = status === 0;
  if (folders) {
    const [got, want] = [texts("patched"), texts(after)];
    same &&= got.size === want.size && [...want].every(([path, data]) => got.get(path)?.equals(data));
  } else {
    same &&= readFileSync("patched").equals(readFileSync(after));
  }
  if (!same) throw new Error(`${tool.name}: the output for ${after} does not make the new text`);
}

// Make random three-way merges with hemodiff and with Git. The two must find
// conflicts in the same merges and must write the same text when there are none.
function merges(count) {
  next = random(1);
  const totals = { count, clean: 0, conflicts: 0, different: 0 };
  const change = (lines) => {
    const out = [...lines];
    for (let i = 1 + below(4); i > 0; i--) {
      out.splice(below(out.length + 1), below(4), ...Array.from({ length: below(4) }, () => `${pick(words)}`));
    }
    return out;
  };
  // Few different lines, so that many of them repeat.
  const words = Array.from({ length: 24 }, (_, i) => `line ${i}`);
  for (let i = 0; i < count; i++) {
    const base = Array.from({ length: 10 + below(50) }, () => pick(words));
    const files = ["ours", "base", "theirs"];
    [change(base), base, change(base)].forEach((lines, side) => write(files[side], lines));
    const ours = spawnSync(hemodiff, files);
    const theirs = spawnSync(git, ["merge-file", "-p", ...files]);
    const clean = theirs.status === 0;
    totals[clean ? "clean" : "conflicts"]++;
    if (ours.status !== (clean ? 0 : 1) || (clean && !ours.stdout.equals(theirs.stdout))) totals.different++;
  }
  return totals;
}

process.chdir(dir);
const merged = merges(2000);
console.log(merged);

for (const tool of tools) {
  tool.version ??= version(tool.path);
  tool.ms = {};
  tool.mb = {};
}
const inputs = [
  { name: "large", paths: twoFiles("large", 100_000, 0.01) },
  { name: "rewrite", paths: twoFiles("rewrite", 20_000, 0.4) },
  { name: "folders", paths: twoFolders(), folders: true },
  { name: "python", paths: pythonReleases(), folders: true },
];
for (const { name, paths, folders } of inputs) {
  // delta and difftastic do a different job, so they run on the files only.
  const runners = tools.filter((tool) => tool.line || !folders);
  const args = (tool) => (folders && tool.tree) || tool.args;
  for (const tool of runners.filter((tool) => tool.line)) check(tool, args(tool), paths, folders);

  // hyperfine splits a command at spaces, and a path can contain one.
  const commands = runners.map((tool) => [`'${tool.path}'`, ...args(tool), ...paths].join(" "));
  // The exit status of a diff is 1 when the inputs are different.
  const options = ["-N", "-i", "--output", "pipe", "--warmup", "1", "--min-runs", "5", "--export-json", "times.json"];
  const runs = runners.map(() => []);
  const median = (measurements, field) => {
    const values = measurements.map((m) => m[field].value).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  const ms = (measurements) => Number((median(measurements, "time_wall_clock") * 1000).toFixed(1));
  const rounds = runners.map((_, first) => {
    const order = runners.map((_, i) => (first + i) % runners.length);
    execFileSync("hyperfine", [...options, ...order.map((i) => commands[i])], { stdio: "ignore" });
    const { results } = JSON.parse(readFileSync("times.json", "utf8"));
    order.forEach((tool, i) => runs[tool].push(...results[i].measurements));
    return Object.fromEntries(order.map((tool, i) => [runners[tool].name, ms(results[i].measurements)]));
  });
  console.log(`${name}: ms in each round`);
  console.table(rounds);
  runners.forEach((tool, i) => {
    tool.ms[name] = ms(runs[i]);
    tool.mb[name] = Math.round(median(runs[i], "memory_peak_resident") / 1e6);
  });
}

const result = {
  date: new Date().toLocaleDateString("sv"),
  machine: run("sysctl", "-n", "machdep.cpu.brand_string"),
  macos,
  merges: merged,
  tools: tools.map(({ name, version, ms }) => ({ name, version, ms })),
};
writeFileSync(join(root, "docs/components/bench.json"), `${JSON.stringify(result, null, 2)}\n`);
for (const unit of ["ms", "mb"]) {
  console.log(unit);
  console.table(Object.fromEntries(tools.map((tool) => [tool.name, tool[unit]])));
}
