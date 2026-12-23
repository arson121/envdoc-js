# envdoc-js

Find environment variables in your JS/TS code and keep `.env.example` in sync.

`envdoc` scans your source files for environment variable reads, compares them with your `.env.example`, reports drift, and can add missing entries automatically.

```sh
npx envdoc-js check
```

## Why

- Spot variables used in code but missing from `.env.example` before a teammate hits a crash.
- Keep `.env.example` tidy with `sync --prune`.
- Run `check` in CI so new config always gets documented.

## Install

```sh
npm install --global envdoc-js
# or
pnpm add -g envdoc-js
# or run without installing
npx envdoc-js scan
```

Requires Node.js 18 or newer. Zero dependencies.

## Quick start

```sh
# 1. See what your code reads
envdoc scan

# 2. Check .env.example against your code
envdoc check

# 3. Add missing variables to .env.example
envdoc sync
```

## Commands

### `envdoc scan [dir]`

Lists every environment variable found in the code with its first locations.

```text
$ envdoc scan
Found 3 variables in 42 files:

API_KEY  src/config.ts:4
DATABASE_URL  src/db/client.ts:12
PORT  src/server.ts:8
```

Add `--json` for machine-readable output:

```json
{
  "filesScanned": 42,
  "variables": {
    "API_KEY": [{ "file": "src/config.ts", "line": 4, "column": 25 }],
    "DATABASE_URL": [{ "file": "src/db/client.ts", "line": 12, "column": 18 }],
    "PORT": [{ "file": "src/server.ts", "line": 8, "column": 14 }]
  }
}
```

### `envdoc check [dir]`

Compares variables in code with `.env.example` (or `--example <file>`).

```text
$ envdoc check
Missing from .env.example:
  - API_KEY  src/config.ts:4
Unused in .env.example:
  - OLD_KEY
1 missing, 1 unused. Run envdoc sync to update .env.example.
```

Exit codes:

| Code | Meaning                                                 |
| ---- | ------------------------------------------------------- |
| `0`  | Everything used in code is documented                   |
| `1`  | Missing variables, or unused variables with `--strict`  |
| `2`  | Invalid arguments, missing directory, or file I/O error |

Running `envdoc` with just a directory is shorthand for `envdoc check <dir>`.

### `envdoc sync [dir]`

Adds variables found in code but missing from the example file. Existing lines, values, order, and comments are left alone. New variables are appended in sorted order.

```text
$ envdoc sync
Added 2 variables to .env.example: API_KEY, DATABASE_URL
Updated .env.example.
```

Useful flags:

- `--prune` removes variables from the example file that no longer appear in code.
- `--dry-run` prints what would change without writing the file.
- `--example <file>` targets another file, such as `.env.template` or `example.env`.

## What gets detected

`envdoc` understands:

- `process.env.NAME` and `import.meta.env.NAME`
- Optional chaining: `process.env?.NAME`
- Bracket access with a string literal: `process.env["NAME"]`, `process.env['NAME']`
- Destructuring: `const { PORT, DB_URL: databaseUrl } = process.env`
- Destructuring from `import.meta.env`
- Template expressions: `` `${process.env.BASE_URL}/api` ``

It ignores comments, plain strings, plain template text, and common build/vendor directories (`node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`, `.nuxt`, `.output`, `.turbo`, `.cache`, `vendor`).

Found files have these extensions by default: `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`, `.vue`, `.svelte`, `.astro`.

Runtime built-ins are skipped by default so they do not show up as missing:

- For `process.env`: `NODE_ENV`
- For `import.meta.env`: `MODE`, `BASE_URL`, `PROD`, `DEV`, `SSR`

Pass `--include-runtime` to include them.

## Options

```text
--json               Print machine-readable JSON
--example <file>     Env file to compare/update (default: .env.example)
--ignore <names>     Comma-separated directory names to skip (repeatable)
--include-runtime    Include runtime built-ins (NODE_ENV, MODE, DEV, ...)
--strict             check: fail when .env.example has unused variables
--prune              sync: remove variables not found in code
--dry-run            sync: show changes without writing
-h, --help           Show help
-v, --version        Show version
```

## Use in CI

```yaml
name: Check env docs

on: [push, pull_request]

jobs:
  envdoc:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx envdoc-js check --strict
```

## Programmatic API

The package also exports its building blocks:

```js
import { extractEnvVars, scanProject, diffDotenv, syncDotenv } from "envdoc-js";

const { vars } = await scanProject(process.cwd());
const example = "PORT=\n";
console.log(diffDotenv(example, [...vars.keys()]));
```

- `extractEnvVars(source, { includeRuntime })` returns `{ name, line, column }[]`.
- `scanProject(root, { ignore, includeRuntime })` returns `{ filesScanned, vars }` where `vars` is a `Map<string, Location[]>`.
- `diffDotenv(text, codeNames)` returns `{ missing, unused }`.
- `syncDotenv(text, codeNames, { prune })` returns `{ content, added, removed, changed }`.

## Limitations

- `envdoc` is a lightweight static scanner, not a full parser. Dynamic access such as `process.env[name]` is skipped.
- It does not load `.env` files or validate values. It only compares variable names.
- Comments inside destructuring patterns and exotic syntax may be misread. Open an issue with a small example if you find a case.

## Development

```sh
npm test
```

Tests use the built-in `node:test` runner. No install step is needed beyond Node.js.

## License

MIT
