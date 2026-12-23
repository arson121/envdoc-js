import assert from "node:assert/strict";
import { test } from "node:test";
import { extractEnvVars } from "../src/extract.js";

test("extracts dot, bracket, optional, destructured, and template variables", () => {
  const source = [
    "const port = process.env.PORT;",
    "const db = process.env['DATABASE_URL'];",
    "const key = process.env?.API_KEY;",
    "const site = import.meta.env.VITE_SITE;",
    "const { HOST, DEBUG: debug = true, ...rest } = process.env;",
    "const url = `${process.env.BASE_PATH}/api`;",
    'const quoted = process.env["QUOTED_KEY"];',
  ].join("\n");

  const variables = extractEnvVars(source);
  assert.deepEqual(
    variables.map((variable) => variable.name),
    [
      "PORT",
      "DATABASE_URL",
      "API_KEY",
      "VITE_SITE",
      "HOST",
      "DEBUG",
      "BASE_PATH",
      "QUOTED_KEY",
    ],
  );
  assert.equal(variables[0].line, 1);
  assert.equal(variables[4].line, 5);
});

test("ignores comments, strings, and plain template text", () => {
  const source = `
// process.env.COMMENTED
/* process.env.BLOCK_COMMENT */
const double = "process.env.IN_DOUBLE";
const single = 'process.env.IN_SINGLE';
const plainTemplate = \`process.env.IN_TEMPLATE\`;
const expressionTemplate = \`prefix \${process.env.IN_EXPRESSION} suffix\`;
const real = process.env.REAL;
`;

  const variables = extractEnvVars(source);
  assert.deepEqual(
    variables.map((variable) => variable.name),
    ["IN_EXPRESSION", "REAL"],
  );
});

test("skips runtime built-ins unless includeRuntime is set", () => {
  const source = `
const mode = process.env.NODE_ENV;
const viteMode = import.meta.env.MODE;
const isDev = import.meta.env.DEV;
const custom = import.meta.env.VITE_CUSTOM;
`;
  assert.deepEqual(
    extractEnvVars(source).map((variable) => variable.name),
    ["VITE_CUSTOM"],
  );
  assert.deepEqual(
    extractEnvVars(source, { includeRuntime: true }).map(
      (variable) => variable.name,
    ),
    ["NODE_ENV", "MODE", "DEV", "VITE_CUSTOM"],
  );
});

test("ignores object properties that only end with process.env", () => {
  const source = `
const value = mock.process.env.NOT_REAL;
const real = process.env.REAL;
`;
  assert.deepEqual(
    extractEnvVars(source).map((variable) => variable.name),
    ["REAL"],
  );
});

test("handles dynamic bracket access without crashing", () => {
  const source = `
const name = "PORT";
const dynamic = process.env[name];
const nested = process.env[process.env.KEY_NAME];
const literal = process.env["REAL"];
`;
  assert.deepEqual(
    extractEnvVars(source).map((variable) => variable.name),
    ["KEY_NAME", "REAL"],
  );
});
