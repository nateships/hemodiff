// Time the windows of hemodiff and Meld on the files of `mise run bench`, and
// compare the sizes of the two apps. `mise run bench:window` runs this script
// and writes docs/components/window.json, which the site shows.
//
// The rules:
// - window.swift times both apps in the same way: from the start of the program
//   until the finished diff is on the screen.
// - The apps take turns, and each one is first in half of the rounds.
// - Both use an empty home folder, so there are no personal settings. One start
//   of each app before the timed rounds fills its caches.
//
// Do not use the computer while it runs. macOS asks for permission to record the
// screen.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROUNDS = 5;
const root = resolve(import.meta.dirname, "..");
const files = join(root, "build/bench.noindex");
const dir = join(root, "build/window");
const home = join(dir, "home");
if (!existsSync(files)) throw new Error("Run `mise run bench` first. It makes the files.");
rmSync(dir, { recursive: true, force: true });
mkdirSync(home, { recursive: true });

const timer = join(dir, "window");
execFileSync("swiftc", ["-O", "-swift-version", "5", "-o", timer, join(root, "scripts/window.swift")]);

const plist = (app) =>
  execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
const apps = [
  { name: "hemodiff", app: join(root, "build/hemodiff dev.app"), program: "Contents/MacOS/hemodiff", args: ["--open", "--wait"] },
  { name: "Meld", app: "/Applications/Meld.app", program: "Contents/MacOS/Meld", args: [] },
].map((app) => ({ ...app, version: plist(app.app), times: { rewrite: [], large: [] } }));

const env = {
  ...process.env,
  HOME: home,
  CFFIXED_USER_HOME: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_DATA_HOME: join(home, ".local/share"),
  XDG_CACHE_HOME: join(home, ".cache"),
};

// The pictures stay in build/window. Look at them: each one must show a finished diff.
function time({ name, app, program, args }, test, round) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const paths = ["old", "new"].map((side) => join(files, `${test}-${side}.py`));
    const picture = join(dir, `${name}-${test}-${round}.png`);
    const out = execFileSync(timer, ["90", picture, join(app, program), ...args, ...paths], { env, encoding: "utf8" });
    const { done, stolen } = JSON.parse(out);
    // A run that draws nothing has no time. Stop, so that no false number goes to the site.
    if (!stolen && !(done > 0)) throw new Error(`${name} drew nothing in round ${round} of ${test}. Look at ${picture}.`);
    if (!stolen) return done;
    console.log(`${stolen} took the focus from ${name}, so this run starts again`);
  }
  throw new Error("Other programs take the focus. Close them and start again.");
}

for (let round = 0; round <= ROUNDS; round++) {
  for (const test of ["rewrite", "large"]) {
    for (const app of round % 2 ? apps : apps.toReversed()) {
      const done = time(app, test, round);
      console.log(round, test, app.name, done);
      if (round > 0) app.times[test].push(done);
    }
  }
}

// The size of all the files in an app. readdirSync goes into linked folders, so
// the set keeps each file one time.
const bytes = (folder) => {
  const paths = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => realpathSync(join(entry.parentPath, entry.name)));
  return [...new Set(paths)].reduce((sum, path) => sum + statSync(path).size, 0);
};
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const result = {
  command: statSync(join(root, "build/hemodiff")).size,
  apps: apps.map(({ name, version, app, times }) => ({
    name,
    version,
    bytes: bytes(app),
    ms: { rewrite: median(times.rewrite), large: median(times.large) },
  })),
};
writeFileSync(join(root, "docs/components/window.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(result);
