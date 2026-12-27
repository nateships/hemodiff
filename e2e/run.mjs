// The parts that all the end-to-end tests use.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const hemodiff = resolve(root, process.env.HEMODIFF ?? "build/hemodiff");
export const mac = process.platform === "darwin";

/** Make an empty folder that goes away after the test. */
export function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "hemodiff-e2e-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** An environment with no settings of a person, for hemodiff and for Git. */
export const clean = (home, more = {}) => ({
  PATH: process.env.PATH,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  ...more,
});

/**
 * Run a command and wait for it. Its input stays open and empty, the same as
 * for an agent, so a command that waits for an answer fails after the timeout.
 * With `input`, the command reads this text and then the end.
 */
export function run(command, args, { cwd = root, env, timeout = 10_000, input }) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, env });
    if (input !== undefined) child.stdin.end(input);
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (out += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (err += text));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(new Error(`${command} ${args.join(" ")} did not exit in ${timeout} ms\n${out}${err}`));
    }, timeout);
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      child.stdin.destroy();
      done({ code, out, err });
    });
  });
}

/** Run Git and stop the test if it fails. */
export async function git(cwd, env, ...args) {
  const r = await run("git", args, { cwd, env });
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.err}`);
  return r.out;
}

/** The text of one side of a file, with one line that changed. */
export const text = (word) => `one\ntwo\n${word}\nfour\nfive\n`;
