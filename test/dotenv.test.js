import assert from "node:assert/strict";
import { test } from "node:test";
import {
  diffDotenv,
  getDotenvKeys,
  parseDotenv,
  syncDotenv,
} from "../src/dotenv.js";

test("parses assignments and ignores comments", () => {
  const text = [
    "# comment",
    "PORT=3000",
    "export API_KEY=abc",
    "",
    "  DB_URL = postgres://localhost/db",
    "NOT AN ASSIGNMENT",
  ].join("\n");
  assert.deepEqual(
    parseDotenv(text).map((entry) => entry.key),
    ["PORT", "API_KEY", "DB_URL"],
  );
  assert.deepEqual([...getDotenvKeys(text)], ["PORT", "API_KEY", "DB_URL"]);
});

test("computes missing and unused variables", () => {
  const example = "PORT=3000\nOLD_KEY=\n";
  assert.deepEqual(diffDotenv(example, ["PORT", "API_KEY"]), {
    missing: ["API_KEY"],
    unused: ["OLD_KEY"],
  });
});

test("adds missing variables while preserving comments and order", () => {
  const example = "# App config\nPORT=3000\n";
  const result = syncDotenv(example, ["PORT", "API_URL", "API_KEY"]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.added, ["API_KEY", "API_URL"]);
  assert.deepEqual(result.removed, []);
  assert.equal(
    result.content,
    "# App config\nPORT=3000\n\nAPI_KEY=\nAPI_URL=\n",
  );
});

test("creates contents from scratch when the example file is empty", () => {
  const result = syncDotenv("", ["PORT", "API_KEY"]);
  assert.equal(result.content, "API_KEY=\nPORT=\n");
});

test("is a no-op when everything is documented", () => {
  const example = "PORT=3000";
  const result = syncDotenv(example, ["PORT"]);
  assert.equal(result.changed, false);
  assert.equal(result.content, example);
});

test("prunes unused variables but keeps comments", () => {
  const example = "# Keep me\nPORT=3000\nOLD_KEY=1\n";
  const result = syncDotenv(example, ["PORT", "NEW_KEY"], { prune: true });
  assert.deepEqual(result.removed, ["OLD_KEY"]);
  assert.deepEqual(result.added, ["NEW_KEY"]);
  assert.equal(result.content, "# Keep me\nPORT=3000\n\nNEW_KEY=\n");
});

test("preserves CRLF line endings", () => {
  const example = "PORT=3000\r\n";
  const result = syncDotenv(example, ["PORT", "API_KEY"], { prune: false });
  assert.equal(result.content, "PORT=3000\r\n\r\nAPI_KEY=\r\n");
});
