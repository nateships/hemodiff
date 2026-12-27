// Run the command the way a person, an agent or Git does. The tests check the
// output and the exit status, and that the command always exits without help.
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { clean, folder, git, hemodiff, mac, root, run, text } from "./run.mjs";

/** Two files, and a function that runs hemodiff in their folder. */
function setup(t) {
  const cwd = folder(t);
  const env = clean(cwd);
  const write = (name, body) => writeFileSync(join(cwd, name), body);
  write("old.txt", text("three"));
  write("new.txt", text("THREE"));
  return { cwd, env, write, hemo: (...args) => run(hemodiff, args, { cwd, env }) };
}

const DIFF = `--- old.txt
+++ new.txt
@@ -1,5 +1,5 @@
 one
 two
-three
+THREE
 four
 five
`;

test("prints a diff that has no colors in a pipe", async (t) => {
  const { hemo } = setup(t);
  assert.deepEqual(await hemo("old.txt", "new.txt"), { code: 1, out: DIFF, err: "" });
});

test("prints nothing for equal files", async (t) => {
  const { hemo } = setup(t);
  assert.deepEqual(await hemo("old.txt", "old.txt"), { code: 0, out: "", err: "" });
  assert.deepEqual(await hemo("-i", "old.txt", "new.txt"), { code: 0, out: "", err: "" });
});

test("ignores times and a pattern, and prints the lines of the files", async (t) => {
  const { cwd, hemo } = setup(t);
  writeFileSync(join(cwd, "a.log"), "05:06:26 start id=1\n05:06:27 ready\n");
  writeFileSync(join(cwd, "b.log"), "05:07:44 start id=2\n05:07:45 ready\n");
  const time = ["--ignore-preset", "time"];
  assert.deepEqual(await hemo(...time, "--ignore-text", "id=\\d+", "a.log", "b.log"), { code: 0, out: "", err: "" });
  const r = await hemo(...time, "a.log", "b.log");
  assert.equal(r.code, 1);
  assert.equal(r.out, "--- a.log\n+++ b.log\n@@ -1,2 +1,2 @@\n-05:06:26 start id=1\n+05:07:44 start id=2\n 05:06:27 ready\n");
  assert.equal((await hemo("--ignore-text", "(", "a.log", "b.log")).code, 2);
});

test("reports an error with status 2", async (t) => {
  const { hemo } = setup(t);
  for (const args of [["old.txt", "missing.txt"], ["old.txt"], ["--unknown"], []]) {
    const r = await hemo(...args);
    assert.equal(r.code, 2, args.join(" "));
    assert.equal(r.out, "");
    assert.match(r.err, /^hemodiff: /);
  }
});

test("finds the rows of a table by a key, with a tolerance and without a column", async (t) => {
  const { hemo, write } = setup(t);
  write("old.csv", "id,price,time\n1,1.50,8:00\n2,7,8:00\n");
  write("new.csv", "id,price,time\n2,8,9:00\n1,1.505,9:00\n");
  const rules = ["--key", "id", "--skip-column", "time", "--number-tolerance"];
  assert.deepEqual(await hemo(...rules, "15%", "old.csv", "new.csv"), { code: 0, out: "", err: "" });
  const r = await hemo(...rules, "0.01", "old.csv", "new.csv");
  assert.equal(r.code, 1);
  assert.match(r.out, /\n {2}1 │ {2}1\.50\n- 2 │ {5}7\n\+ 2 │ {5}8\n$/);
  assert.equal((await hemo("--key", "no", "old.csv", "new.csv")).code, 2);
  assert.equal((await hemo("--number-tolerance", "much", "old.csv", "new.csv")).code, 2);
});

test("compares standard input with a file", async (t) => {
  const { cwd, env, hemo } = setup(t);
  const input = text("three");
  assert.deepEqual(await run(hemodiff, ["-", "new.txt"], { cwd, env, input }), { code: 1, out: DIFF.replace("--- old.txt", "--- -"), err: "" });
  assert.deepEqual(await run(hemodiff, ["old.txt", "-"], { cwd, env, input }), { code: 0, out: "", err: "" });
  const both = await hemo("-", "-");
  assert.equal(both.code, 2);
  assert.match(both.err, /only one side/);
});

test("compares a version in Git from a pipe", async (t) => {
  const { cwd, env, write } = setup(t);
  await git(cwd, env, "init", "-q");
  await git(cwd, env, "add", "old.txt");
  await git(cwd, env, "commit", "-qm", "one");
  write("old.txt", text("THREE"));
  const r = await run("bash", ["-c", `git show HEAD:old.txt | '${hemodiff}' - old.txt`], { cwd, env });
  assert.deepEqual(r, { code: 1, out: DIFF.replace("--- old.txt", "--- -").replace("+++ new.txt", "+++ old.txt"), err: "" });
});

test("compares the output of two commands", async (t) => {
  const { cwd, env } = setup(t);
  const r = await run("bash", ["-c", `'${hemodiff}' --label old.txt --label new.txt <(cat old.txt) <(cat new.txt)`], { cwd, env });
  assert.deepEqual(r, { code: 1, out: DIFF, err: "" });
});

test("compares two folders", async (t) => {
  const { cwd, hemo } = setup(t);
  for (const side of ["a", "b"]) {
    mkdirSync(join(cwd, side));
    writeFileSync(join(cwd, side, "same.txt"), "same\n");
    writeFileSync(join(cwd, side, "word.txt"), text(side));
  }
  const r = await hemo("a", "b");
  assert.equal(r.code, 1);
  assert.match(r.out, /-a\n\+b\n/);
  assert.doesNotMatch(r.out, /same\.txt/);
});

test("never reads an excluded folder", async (t) => {
  const { cwd, hemo } = setup(t);
  const closed = join(cwd, "a/node_modules");
  mkdirSync(closed, { recursive: true });
  mkdirSync(join(cwd, "b"));
  writeFileSync(join(cwd, "a/word.txt"), text("three"));
  writeFileSync(join(cwd, "b/word.txt"), text("THREE"));
  writeFileSync(join(cwd, "b/run.log"), "log\n");
  writeFileSync(join(cwd, "b/.gitignore"), "*.log\n");
  writeFileSync(join(cwd, "a/.gitignore"), "*.log\n");
  // hemodiff reports an error if it opens this folder.
  chmodSync(closed, 0o000);
  let all, r;
  try {
    all = await hemo("--stat", "a", "b");
    r = await hemo("--stat", "-x", "node_modules", "--gitignore", "a", "b");
  } finally {
    chmodSync(closed, 0o755);
  }
  // The rights of a folder do not stop root.
  if (process.getuid() !== 0) assert.equal(all.code, 2);
  assert.equal(r.code, 1, r.err);
  assert.equal(r.err, "");
  assert.match(r.out, /word\.txt/);
  assert.doesNotMatch(r.out, /node_modules|run\.log/);
});

test("finds a file that moved", async (t) => {
  const { cwd, hemo } = setup(t);
  for (const dir of ["a/old", "b/new"]) mkdirSync(join(cwd, dir), { recursive: true });
  writeFileSync(join(cwd, "a/old/word.txt"), text("three"));
  writeFileSync(join(cwd, "b/new/name.txt"), text("THREE"));
  const diff = DIFF.replace("old.txt", "a/old/word.txt").replace("new.txt", "b/new/name.txt");
  assert.deepEqual(await hemo("--moves", "a", "b"), { code: 1, out: `Moved a/old/word.txt to b/new/name.txt\n${diff}`, err: "" });
  // The option is necessary, because the output without it is the output of diff.
  assert.doesNotMatch((await hemo("a", "b")).out, /Moved/);
  // A file with a new name and the same content is a difference too.
  writeFileSync(join(cwd, "b/new/name.txt"), text("three"));
  assert.deepEqual(await hemo("-M", "a", "b"), { code: 1, out: "Moved a/old/word.txt to b/new/name.txt\n", err: "" });
});

test("compares a tar archive with a folder", async (t) => {
  const { cwd, hemo, env } = setup(t);
  for (const [dir, word] of [["app-1", "one"], ["app-2", "two"]]) {
    mkdirSync(join(cwd, dir));
    writeFileSync(join(cwd, dir, "word.txt"), text(word));
    const tar = await run("tar", ["-czf", `${dir}.tgz`, dir], { cwd, env: { ...env, COPYFILE_DISABLE: "1" } });
    assert.equal(tar.code, 0, tar.err);
  }
  assert.deepEqual(await hemo("app-1.tgz", "app-1"), { code: 0, out: "", err: "" });
  assert.deepEqual(await hemo("--stat", "app-1.tgz", "app-2.tgz"), { code: 1, out: "+1 -1 app-2.tgz/app-2/word.txt\n", err: "" });
  assert.equal((await hemo("--as", "text", "app-1.tgz", "app-2.tgz")).out, "Binary files app-1.tgz and app-2.tgz differ\n");
});

test("compares two databases by table and row, and does not change them", async (t) => {
  const { cwd, hemo } = setup(t);
  const open = ["a.db", "b.db"].map((name) => new DatabaseSync(join(cwd, name)));
  t.after(() => open.forEach((db) => db.close()));
  open.forEach((db, i) => {
    // The rows stay in the file a.db-wal or b.db-wal while the database is open.
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE city (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE same (x)");
    db.exec(`INSERT INTO city VALUES (1, 'Porto'), (2, '${i ? "Lisbon" : "Lisboa"}')`);
  });
  const files = () => readdirSync(cwd).filter((name) => name.includes(".db")).map((name) => [name, readFileSync(join(cwd, name), "base64")]);
  const before = files();
  assert.deepEqual(await hemo("a.db", "b.db"), {
    code: 1,
    out: "--- a.db/city.tsv\n+++ b.db/city.tsv\n@@ -1,3 +1,3 @@\n id\tname\n 1\tPorto\n-2\tLisboa\n+2\tLisbon\n",
    err: "",
  });
  assert.deepEqual(files(), before);
});

test("compares the text of two PDF files", async (t) => {
  const { cwd, hemo } = setup(t);
  // The cross-reference table is after the objects, with the place of each one.
  const pdf = (words, info = "") => {
    const page = `BT /F1 12 Tf 72 700 Td (Ward report) Tj 0 -14 Td (${words}) Tj ET`;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${page.length} >>\nstream\n${page}\nendstream`,
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${info}>>`,
    ];
    let out = "%PDF-1.4\n";
    const places = objects.map((o, i) => {
      const at = String(out.length).padStart(10, "0");
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return `${at} 00000 n \n`;
    });
    const table = `xref\n0 6\n0000000000 65535 f \n${places.join("")}`;
    return `${out}${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${out.length}\n%%EOF\n`;
  };
  writeFileSync(join(cwd, "a.pdf"), pdf("12 units"));
  writeFileSync(join(cwd, "b.pdf"), pdf("14 units"));
  writeFileSync(join(cwd, "c.pdf"), pdf("12 units", "/Name /F1 "));
  const r = await hemo("a.pdf", "b.pdf");
  assert.equal(r.code, 1);
  assert.equal(r.err, "");
  assert.equal(r.out, "The text of the PDF files. This is not a patch.\n--- a.pdf\n+++ b.pdf\n@@ -1,2 +1,2 @@ page 1\n Ward report\n-12 units\n+14 units\n");
  assert.deepEqual(await hemo("a.pdf", "c.pdf"), { code: 1, out: "PDF files a.pdf and c.pdf have the same text, but they differ\n", err: "" });
  assert.match((await hemo("--as", "hex", "a.pdf", "b.pdf")).out, /^The bytes/);
});

test("prints the bytes of a binary file only on request", async (t) => {
  const { cwd, hemo } = setup(t);
  writeFileSync(join(cwd, "a.bin"), Buffer.from([0, 1, 2, 255]));
  writeFileSync(join(cwd, "b.bin"), Buffer.from([0, 1, 3, 255]));
  assert.equal((await hemo("a.bin", "b.bin")).out, "Binary files a.bin and b.bin differ\n");
  const { code, out } = await hemo("--as", "hex", "a.bin", "b.bin");
  assert.equal(code, 1);
  assert.match(out, /^-00000000  00 01 02 ff +\.{4}$/m);
  assert.match(out, /^\+00000000  00 01 03 ff +\.{4}$/m);
});

test("the settings of the window do not change the output", async (t) => {
  const { cwd, hemo } = setup(t);
  const own = join(cwd, "Library/Application Support/hemodiff");
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "settings"), "ignore-case = true\nignore-space = all\n");
  assert.equal((await hemo("old.txt", "new.txt")).out, DIFF);
});

test("merges three files", async (t) => {
  const { cwd, write, hemo } = setup(t);
  write("base.txt", "1\n2\n3\n4\n5\n");
  write("mine.txt", "one\n2\n3\n4\n5\n");
  write("theirs.txt", "1\n2\n3\n4\nfive\n");
  const merged = "one\n2\n3\n4\nfive\n";
  assert.deepEqual(await hemo("mine.txt", "base.txt", "theirs.txt"), { code: 0, out: merged, err: "" });
  assert.equal((await hemo("-o", "out.txt", "mine.txt", "base.txt", "theirs.txt")).code, 0);
  assert.equal(readFileSync(join(cwd, "out.txt"), "utf8"), merged);

  write("theirs.txt", "uno\n2\n3\n4\n5\n");
  const r = await hemo("mine.txt", "base.txt", "theirs.txt");
  assert.equal(r.code, 1);
  assert.match(r.out, /^<<<<<<< mine\.txt\none\n=======\nuno\n>>>>>>> theirs\.txt\n/);
});

test("Linux refuses a window at once", { skip: mac }, async (t) => {
  const { hemo } = setup(t);
  assert.equal((await hemo("--open", "old.txt", "new.txt")).code, 2);
});

test("git difftool prints each file", async (t) => {
  const { cwd, env, write } = setup(t);
  await git(cwd, env, "init", "-q");
  await git(cwd, env, "add", "old.txt", "new.txt");
  await git(cwd, env, "commit", "-qm", "first");
  write("old.txt", text("changed"));
  write("new.txt", text("other"));
  await git(cwd, env, "config", "difftool.hemodiff.cmd", `'${hemodiff}' "$LOCAL" "$REMOTE"`);
  const out = await git(cwd, env, "difftool", "-y", "--tool=hemodiff");
  assert.match(out, /-three\n\+changed\n/);
  assert.match(out, /-THREE\n\+other\n/);
});

test("git mergetool takes a merge and refuses a conflict", async (t) => {
  const { cwd, env } = setup(t);
  // Git leaves the conflict to the tool, because it does not merge binary files.
  await conflict(cwd, env, "1\n2\n3\n4\n5\n", "one\n2\n3\n4\n5\n", "1\n2\n3\n4\nfive\n");
  const tool = `'${hemodiff}' -o "$MERGED" "$LOCAL" "$BASE" "$REMOTE"`;
  await git(cwd, env, "config", "mergetool.hemodiff.cmd", tool);
  await git(cwd, env, "config", "mergetool.hemodiff.trustExitCode", "true");
  const good = await run("git", ["mergetool", "-y", "--tool=hemodiff"], { cwd, env });
  assert.equal(good.code, 0, good.err);
  assert.equal(readFileSync(join(cwd, "word.txt"), "utf8"), "one\n2\n3\n4\nfive\n");
  assert.equal(await git(cwd, env, "ls-files", "-u"), "");

  await git(cwd, env, "merge", "--abort");
  await conflict(cwd, env, text("base"), text("mine"), text("theirs"));
  const bad = await run("git", ["mergetool", "-y", "--tool=hemodiff"], { cwd, env });
  assert.equal(bad.code, 1);
  assert.match(await git(cwd, env, "ls-files", "-u"), /word\.txt/);
});

let count = 0;

/** Start a merge of word.txt that Git cannot complete. */
async function conflict(cwd, env, base, mine, theirs) {
  const name = `side${(count += 1)}`;
  const commit = async (body) => {
    writeFileSync(join(cwd, "word.txt"), body);
    await git(cwd, env, "add", "word.txt", ".gitattributes");
    await git(cwd, env, "commit", "-qm", "change");
  };
  if (count === 1) await git(cwd, env, "init", "-q");
  writeFileSync(join(cwd, ".gitattributes"), "word.txt -merge\n");
  await commit(base);
  await git(cwd, env, "switch", "-qc", name);
  await commit(theirs);
  await git(cwd, env, "switch", "-q", "-");
  await commit(mine);
  const r = await run("git", ["merge", name], { cwd, env });
  assert.equal(r.code, 1, r.err);
}

test("--pixel-tolerance ignores small color changes in images", async (t) => {
  const { cwd, hemo } = setup(t);
  mkdirSync(join(cwd, "a"));
  mkdirSync(join(cwd, "b"));
  writeFileSync(join(cwd, "a/x.bmp"), gray(100));
  writeFileSync(join(cwd, "b/x.bmp"), gray(103));
  const same = { code: 0, out: "", err: "" };
  const line = "Images a/x.bmp and b/x.bmp differ: 4x4, all pixels changed\n";
  assert.deepEqual(await hemo("a/x.bmp", "b/x.bmp"), { code: 1, out: line, err: "" });
  assert.deepEqual(await hemo("--pixel-tolerance", "2", "a/x.bmp", "b/x.bmp"), { code: 1, out: line, err: "" });
  assert.deepEqual(await hemo("--pixel-tolerance", "3", "a/x.bmp", "b/x.bmp"), same);
  assert.deepEqual(await hemo("--pixel-tolerance", "3", "--brief", "a/x.bmp", "b/x.bmp"), same);
  assert.deepEqual(await hemo("--pixel-tolerance", "3", "a", "b"), same);
  assert.equal((await hemo("a", "b")).code, 1);
  assert.equal((await hemo("--pixel-tolerance", "256", "a", "b")).code, 2);
});

test("--html writes one page and prints nothing", async (t) => {
  const { cwd, hemo } = setup(t);
  mkdirSync(join(cwd, "a"));
  mkdirSync(join(cwd, "b"));
  writeFileSync(join(cwd, "a/x.bmp"), gray(100));
  writeFileSync(join(cwd, "b/x.bmp"), gray(103));
  writeFileSync(join(cwd, "a/y.html"), "<script src='https://example.com/x.js'></script>\n");
  writeFileSync(join(cwd, "b/y.html"), "<p>\n");
  assert.deepEqual(await hemo("--html", "page.html", "a", "b"), { code: 1, out: "", err: "" });
  const page = readFileSync(join(cwd, "page.html"), "utf8");
  // The image is in the page, and the code in the file is only text.
  assert.ok(page.includes(`src="data:image/bmp;base64,${gray(103).toString("base64")}"`));
  assert.ok(page.includes("&lt;script src=&#39;https://example.com/x.js&#39;&gt;"));
  assert.doesNotMatch(page, /<(script|link|iframe|object|a href="[^#])|url\(|src="(?!data:)/);
  assert.deepEqual(await hemo("--html", "same.html", "a", "a"), { code: 0, out: "", err: "" });
  assert.match(readFileSync(join(cwd, "same.html"), "utf8"), /No differences/);
  // The page never replaces a file to compare, also if the path is different.
  const lost = await hemo("--html", "./a/y.html", "a/y.html", "b/y.html");
  assert.equal(lost.code, 2);
  assert.match(readFileSync(join(cwd, "a/y.html"), "utf8"), /^<script/);
  const both = await hemo("--html", "x.html", "--open", "a", "b");
  assert.equal(both.code, 2);
});

/** A BMP image of 4 by 4 pixels that all have the same gray. */
function gray(level) {
  const data = Buffer.alloc(54 + 48, level);
  data.fill(0, 0, 54);
  data.write("BM");
  data.writeUInt32LE(data.length, 2);
  data.writeUInt32LE(54, 10);
  data.writeUInt32LE(40, 14);
  data.writeInt32LE(4, 18);
  data.writeInt32LE(4, 22);
  data.writeUInt16LE(1, 26);
  data.writeUInt16LE(24, 28);
  return data;
}

test("describes images in one line and never prints them", async (t) => {
  const { cwd, hemo } = setup(t);
  const demo = join(root, "docs/demo/images");
  for (const name of ["before.png", "after.png"]) copyFileSync(join(demo, name), join(cwd, name));
  assert.deepEqual(await hemo("before.png", "before.png"), { code: 0, out: "", err: "" });
  const line = /^Images before\.png and after\.png differ: 960x640, \d+\.\d% of the pixels changed\n$/;
  for (const args of [[], ["--stat"]]) {
    const r = await hemo(...args, "before.png", "after.png");
    assert.equal(r.code, 1);
    assert.match(r.out, line);
    assert.equal(r.err, "");
  }
  // A text next to an image has nothing that a person can compare.
  const r = await hemo("old.txt", "after.png");
  assert.deepEqual(r, { code: 1, out: "Binary files old.txt and after.png differ\n", err: "" });
});
