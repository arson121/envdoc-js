import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runCli } from "../src/cli.js";

async function createProject(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "envdoc-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    path.join(directory, "server.js"),
    [
      "const port = process.env.PORT;",
      "const key = process.env['API_KEY'];",
      "// process.env.COMMENTED_OUT",
      "",
    ].join("\n"),
  );
  return directory;
}

async function invoke(args, cwd) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(args, {
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
    cwd,
  });
  return { code, stdout, stderr };
}

test("scan lists variables with locations", async (t) => {
  const directory = await createProject(t);
  const result = await invoke(["scan", directory], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Found 2 variables in 1 files:/);
  assert.match(result.stdout, /API_KEY {2}server\.js:2/);
  assert.match(result.stdout, /PORT {2}server\.js:1/);
});

test("check fails when variables are missing, then passes after sync", async (t) => {
  const directory = await createProject(t);

  const before = await invoke(["check", directory], directory);
  assert.equal(before.code, 1);
  assert.match(before.stdout, /No \.env\.example found\./);
  assert.match(before.stdout, /Missing from \.env\.example:/);

  const sync = await invoke(["sync", directory], directory);
  assert.equal(sync.code, 0);
  assert.match(
    sync.stdout,
    /Added 2 variables to \.env\.example: API_KEY, PORT/,
  );
  assert.equal(
    await readFile(path.join(directory, ".env.example"), "utf8"),
    "API_KEY=\nPORT=\n",
  );

  const after = await invoke(["check", directory], directory);
  assert.equal(after.code, 0);
  assert.match(
    after.stdout,
    /All 2 environment variables used in code are documented in \.env\.example\./,
  );
});

test("strict check fails on unused variables, non-strict warns", async (t) => {
  const directory = await createProject(t);
  await writeFile(
    path.join(directory, ".env.example"),
    "PORT=\nAPI_KEY=\nOLD_KEY=\n",
  );

  const relaxed = await invoke(["check", directory], directory);
  assert.equal(relaxed.code, 0);
  assert.match(relaxed.stdout, /Unused in \.env\.example:\n {2}- OLD_KEY/);

  const strict = await invoke(["check", directory, "--strict"], directory);
  assert.equal(strict.code, 1);
});

test("sync --dry-run reports changes without writing", async (t) => {
  const directory = await createProject(t);
  const result = await invoke(["sync", directory, "--dry-run"], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Would add 2 variables/);
  await assert.rejects(readFile(path.join(directory, ".env.example"), "utf8"), {
    code: "ENOENT",
  });
});

test("sync --prune removes unused variables and preserves others", async (t) => {
  const directory = await createProject(t);
  await writeFile(
    path.join(directory, ".env.example"),
    "# config\nPORT=3000\nSTALE_KEY=1\n",
  );
  const result = await invoke(["sync", directory, "--prune"], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Added 1 variable/);
  assert.match(result.stdout, /Removed 1 unused variable.*STALE_KEY/);
  assert.equal(
    await readFile(path.join(directory, ".env.example"), "utf8"),
    "# config\nPORT=3000\n\nAPI_KEY=\n",
  );
});

test("JSON output is machine-readable", async (t) => {
  const directory = await createProject(t);
  const result = await invoke(["scan", directory, "--json"], directory);
  assert.equal(result.code, 0);
  const data = JSON.parse(result.stdout);
  assert.equal(data.filesScanned, 1);
  assert.deepEqual(Object.keys(data.variables), ["API_KEY", "PORT"]);
});

test("custom example file and ignore option", async (t) => {
  const directory = await createProject(t);
  await writeFile(path.join(directory, "other.env"), "API_KEY=\nPORT=\n");
  const result = await invoke(
    ["check", directory, "--example", "other.env", "--ignore", "dist,tmp"],
    directory,
  );
  assert.equal(result.code, 0);
});

test("missing directory exits with code 2", async (t) => {
  const directory = await createProject(t);
  const result = await invoke(
    ["scan", path.join(directory, "missing")],
    directory,
  );
  assert.equal(result.code, 2);
  assert.match(result.stderr, /Directory not found/);
});

test("unquoted directory paths with spaces are rejoined", async (t) => {
  const directory = await createProject(t);
  const spaced = path.join(directory, "folder with spaces");
  await mkdir(spaced, { recursive: true });
  await writeFile(
    path.join(spaced, "config.js"),
    "export const port = process.env.NESTED_PORT;\n",
  );

  // Emulate a shell that splits an unquoted path on spaces.
  const result = await invoke(["scan", ...spaced.split(" ")], directory);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /NESTED_PORT {2}config\.js:1/);
});
