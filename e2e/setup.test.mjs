// Set up Git with hemodiff. Each test has its own home folder, so the
// configuration of a person never changes.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { clean, folder, git, hemodiff, mac, run, text } from "./run.mjs";

function setup(t, config, name = ".gitconfig") {
  const home = folder(t);
  const file = join(home, name);
  mkdirSync(join(file, ".."), { recursive: true });
  if (config !== undefined) writeFileSync(file, config);
  const env = clean(home);
  const hemo = async (what) => {
    const r = await run(hemodiff, ["--git-setup", what], { cwd: home, env });
    assert.equal(r.code, 0, r.err);
    return r.out;
  };
  return { home, file, env, hemo, read: () => readFileSync(file, "utf8") };
}

const own = `# My settings
[user]
	name = Someone # a comment
[diff]
	tool = first
	tool = "second one"
	algorithm = histogram
[difftool "hemodiff"]
	cmd = my \\"$LOCAL\\" command
`;

test("show changes nothing and is a correct configuration", async (t) => {
  const { home, file, env, hemo, read } = setup(t, own);
  const shown = await hemo("show");
  assert.match(shown, /# now: first\n\t# now: second one\n\ttool = hemodiff\n/);
  assert.equal(read(), own);
  // Git reads the text the same way as the settings that "on" writes.
  writeFileSync(join(home, "shown"), shown);
  await hemo("on");
  for (const line of (await git(home, env, "config", "--file", "shown", "--list")).trim().split("\n")) {
    const key = line.slice(0, line.indexOf("="));
    assert.equal(await git(home, env, "config", "--file", file, key), await git(home, env, "config", "--file", "shown", key));
  }
});

test("off gives the old settings back", async (t) => {
  const { home, env, hemo, read } = setup(t, own);
  assert.match(await hemo("on"), /settings changed in .*\.gitconfig\./);
  assert.match(await hemo("on"), /already uses/);
  await hemo("off");
  assert.equal(await git(home, env, "config", "--get-all", "diff.tool"), "first\nsecond one\n");
  assert.equal(await git(home, env, "config", "difftool.hemodiff.cmd"), 'my "$LOCAL" command\n');
  assert.doesNotMatch(read(), /hemodiff-window|mergetool|prompt/);
  assert.match(read(), /# My settings\n\[user\]\n\tname = Someone # a comment\n/);
  const again = await run(hemodiff, ["--git-setup", "off"], { cwd: home, env });
  assert.equal(again.code, 2);
  assert.match(again.err, /nothing to undo/);
});

test("off keeps a setting that changed after the setup", async (t) => {
  const { home, env, hemo } = setup(t, own);
  await hemo("on");
  await git(home, env, "config", "--global", "merge.tool", "mine");
  await hemo("off");
  assert.equal(await git(home, env, "config", "merge.tool"), "mine\n");
  assert.equal((await run("git", ["config", "mergetool.hemodiff.cmd"], { cwd: home, env })).code, 1);
});

test("the setup makes a file, uses a link and follows ~/.config/git", async (t) => {
  const none = setup(t);
  await none.hemo("on");
  assert.match(none.read(), /\[diff\]/);

  const xdg = setup(t, "[user]\n\tname = x\n", ".config/git/config");
  await xdg.hemo("on");
  assert.match(xdg.read(), /tool = hemodiff/);
  assert.ok(!existsSync(join(xdg.home, ".gitconfig")));

  const link = setup(t, own, "dotfiles/gitconfig");
  symlinkSync(link.file, join(link.home, ".gitconfig"));
  await link.hemo("on");
  assert.match(link.read(), /guitool|tool = hemodiff/);
});

test("the setup reports an included file that wins", async (t) => {
  const { home, env } = setup(t, "[include]\n\tpath = more\n");
  writeFileSync(join(home, "more"), "[diff]\n\ttool = other\n");
  // Git writes the new section after the include, so the new value wins.
  assert.equal((await run(hemodiff, ["--git-setup", "on"], { cwd: home, env })).code, 0);
  writeFileSync(join(home, ".gitconfig"), "[diff]\n\ttool = x\n[include]\n\tpath = more\n");
  const r = await run(hemodiff, ["--git-setup", "on"], { cwd: home, env });
  assert.equal(r.code, 2);
  assert.match(r.err, /also sets diff\.tool/);
});

test("git difftool prints and never asks after the setup", async (t) => {
  const { home, env, hemo } = setup(t);
  await hemo("on");
  const cwd = join(home, "repo");
  mkdirSync(cwd);
  await git(cwd, env, "init", "-q");
  writeFileSync(join(cwd, "a.txt"), text("three"));
  await git(cwd, env, "add", ".");
  await git(cwd, env, "commit", "-qm", "first");
  writeFileSync(join(cwd, "a.txt"), text("changed"));
  const out = await git(cwd, env, "difftool");
  assert.match(out, /^--- a\/a\.txt\n\+\+\+ b\/a\.txt\n/);
  assert.match(out, /-three\n\+changed\n/);
  const tool = await run("git", ["config", "diff.guitool"], { cwd, env });
  assert.equal(tool.out, mac ? "hemodiff-window\n" : "");
});
