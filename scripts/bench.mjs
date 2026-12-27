// Time hemodiff and other diff tools on the same files. `mise run bench` runs
// this script with pinned tools and writes docs/components/bench.json, which
// the site shows.
//
// The rules:
// - Each tool gets the same two files. hyperfine starts it without a shell.
// - The output goes to a pipe. GNU diff does less work when the output is
//   /dev/null.
// - git is the binary itself. /usr/bin/git first looks for Xcode, which costs
//   time that is not part of git.
// - The output of each line diff must change the old file into the new file.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dir = join(root, "build/bench");
mkdirSync(dir, { recursive: true });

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
  { name: "hemodiff", path: hemodiff, args: [], patch: true },
  { name: "GNU diff", path: which("diff"), args: ["-u"], patch: true },
  { name: "git diff", path: git, args: ["diff", "--no-index"], patch: true },
  { name: "Apple diff", path: "/usr/bin/diff", args: ["-u"], patch: true, version: `macOS ${macos}` },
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

// Python source with `count` lines. `share` of the lines changes: one third
// each is edited, deleted, or gets a new line after it.
function generate(name, count, share) {
  const next = random(1);
  const below = (n) => Math.floor(next() * n);
  const pick = (list) => list[below(list.length)];
  const verbs = ["read", "write", "open", "close", "merge", "split", "parse", "scan", "count", "find"];
  const nouns = ["line", "block", "file", "edge", "node", "word", "range", "chunk", "state", "index"];
  const word = () => `${pick(verbs)}_${pick(nouns)}`;

  const before = [];
  while (before.length < count) {
    const [a, b] = [word(), word()];
    before.push(`def ${word()}_${below(count)}(${a}, ${b}):`);
    for (let i = 3 + below(9); i > 0; i--) {
      before.push(
        pick([
          `    ${a} = ${word()}(${b}, ${below(1000)})`,
          `    if ${a} > ${below(100)}:`,
          `        return ${b}`,
          `    ${b} += ${below(100)}`,
          "    pass",
        ]),
      );
    }
    before.push(`    return ${a}`, "", "");
  }
  before.length = count;

  const after = before.flatMap((line) => {
    if (next() >= share) return [line];
    return pick([[`${line}  # changed`], [], [line, `    added = ${below(1000000)}`]]);
  });
  writeFileSync(join(dir, `${name}-old.py`), `${before.join("\n")}\n`);
  writeFileSync(join(dir, `${name}-new.py`), `${after.join("\n")}\n`);
}

const demo = join(root, "docs/demo");
copyFileSync(join(demo, "old/transfusion.py"), join(dir, "small-old.py"));
copyFileSync(join(demo, "new/transfusion.py"), join(dir, "small-new.py"));
generate("large", 100_000, 0.01);
generate("rewrite", 20_000, 0.4);

process.chdir(dir);
for (const tool of tools) {
  tool.version ??= version(tool.path);
  tool.ms = {};
}
for (const input of ["small", "large", "rewrite"]) {
  const files = [`${input}-old.py`, `${input}-new.py`];
  for (const tool of tools.filter((tool) => tool.patch)) {
    const { stdout } = spawnSync(tool.path, [...tool.args, ...files], { maxBuffer: 1 << 30 });
    const patched = spawnSync("patch", ["-s", "-o", "patched.py", files[0]], { input: stdout });
    if (patched.status !== 0 || !readFileSync("patched.py").equals(readFileSync(files[1]))) {
      throw new Error(`${tool.name}: the output for ${input} does not make the new file`);
    }
  }

  // hyperfine splits a command at spaces, and a path can contain one.
  const commands = tools.map((tool) => [`'${tool.path}'`, ...tool.args, ...files].join(" "));
  // The exit status of a diff is 1 when the files are different.
  const options = ["-N", "-i", "--output", "pipe", "--warmup", "3", "--export-json", "times.json"];
  execFileSync("hyperfine", [...options, ...commands], { stdio: ["ignore", "inherit", "ignore"] });
  JSON.parse(readFileSync("times.json", "utf8")).results.forEach(({ measurements }, i) => {
    const times = measurements.map((m) => m.time_wall_clock.value * 1000).sort((a, b) => a - b);
    tools[i].ms[input] = Number(times[Math.floor(times.length / 2)].toFixed(1));
  });
}

const result = {
  date: new Date().toLocaleDateString("sv"),
  machine: run("sysctl", "-n", "machdep.cpu.brand_string"),
  macos,
  tools: tools.map(({ name, version, ms }) => ({ name, version, ms })),
};
writeFileSync(join(root, "docs/components/bench.json"), `${JSON.stringify(result, null, 2)}\n`);
console.table(Object.fromEntries(tools.map(({ name, version, ms }) => [name, { version, ...ms }])));
