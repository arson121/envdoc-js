import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { diffDotenv, syncDotenv } from "./dotenv.js";
import { scanProject } from "./project.js";

const VERSION = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;

const HELP = `envdoc ${VERSION}
Find environment variables in JS/TS code and keep .env.example in sync.

Usage:
  envdoc scan [dir] [options]
  envdoc check [dir] [options]
  envdoc sync [dir] [options]
  envdoc [dir]                 Alias for check

Options:
  --json               Print machine-readable JSON
  --example <file>     Env file to compare/update (default: .env.example)
  --ignore <names>     Comma-separated directory names to skip (repeatable)
  --include-runtime    Include runtime built-ins (NODE_ENV, MODE, DEV, ...)
  --strict             check: fail when .env.example has unused variables
  --prune              sync: remove variables not found in code
  --dry-run            sync: show changes without writing
  -h, --help           Show help
  -v, --version        Show version
`;

const COMMANDS = new Set(["scan", "check", "sync"]);

const OPTIONS = {
  json: { type: "boolean", default: false },
  example: { type: "string" },
  ignore: { type: "string", multiple: true, default: [] },
  "include-runtime": { type: "boolean", default: false },
  strict: { type: "boolean", default: false },
  prune: { type: "boolean", default: false },
  "dry-run": { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
};

function displayPath(from, target) {
  const relative = path.relative(from, target);
  return (relative === "" ? target : relative).split(path.sep).join("/");
}

async function readEnvFile(file) {
  try {
    return { text: await readFile(file, "utf8"), missing: false };
  } catch (error) {
    if (error.code === "ENOENT") {
      return { text: "", missing: true };
    }
    throw error;
  }
}

function firstLocation(locations) {
  const location = locations[0];
  return `${location.file}:${location.line}`;
}

export async function runCli(
  argv,
  {
    stdout = process.stdout,
    stderr = process.stderr,
    cwd = process.cwd(),
  } = {},
) {
  const write = (text) => stdout.write(text);
  const writeError = (text) => stderr.write(text);

  if (argv.length === 0) {
    write(HELP);
    return 0;
  }

  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    }));
  } catch (error) {
    writeError(`envdoc: ${error.message}\nRun envdoc --help for usage.\n`);
    return 2;
  }

  if (values.help) {
    write(HELP);
    return 0;
  }
  if (values.version) {
    write(`${VERSION}\n`);
    return 0;
  }

  let command;
  let directoryArgument;
  if (positionals.length > 0 && COMMANDS.has(positionals[0])) {
    command = positionals[0];
    directoryArgument = positionals[1];
    if (positionals.length > 2) {
      writeError("envdoc: too many arguments\nRun envdoc --help for usage.\n");
      return 2;
    }
  } else {
    command = "check";
    directoryArgument = positionals[0];
    if (positionals.length > 1) {
      writeError("envdoc: too many arguments\nRun envdoc --help for usage.\n");
      return 2;
    }
  }

  const root = path.resolve(cwd, directoryArgument ?? ".");
  const ignore = values.ignore
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  const examplePath = values.example
    ? path.isAbsolute(values.example)
      ? values.example
      : path.join(root, values.example)
    : path.join(root, ".env.example");
  const exampleLabel = displayPath(cwd, examplePath);

  try {
    const scanOptions = {
      ignore,
      includeRuntime: values["include-runtime"],
    };

    if (command === "scan") {
      const { filesScanned, vars } = await scanProject(root, scanOptions);
      if (values.json) {
        write(
          `${JSON.stringify(
            { filesScanned, variables: Object.fromEntries(vars) },
            null,
            2,
          )}\n`,
        );
        return 0;
      }
      if (vars.size === 0) {
        write(`No environment variables found in ${filesScanned} files.\n`);
        return 0;
      }
      const lines = [...vars].map(([name, locations]) => {
        const shown = locations
          .slice(0, 3)
          .map((location) => `${location.file}:${location.line}`)
          .join(", ");
        const extra =
          locations.length > 3 ? ` (+${locations.length - 3} more)` : "";
        return `${name}  ${shown}${extra}`;
      });
      write(
        `Found ${vars.size} variable${vars.size === 1 ? "" : "s"} in ${filesScanned} files:\n\n${lines.join("\n")}\n`,
      );
      return 0;
    }

    const example = await readEnvFile(examplePath);

    if (command === "check") {
      const { vars } = await scanProject(root, scanOptions);
      const codeNames = [...vars.keys()];
      const { missing, unused } = diffDotenv(example.text, codeNames);
      const failed = missing.length > 0 || (values.strict && unused.length > 0);

      if (values.json) {
        write(
          `${JSON.stringify(
            {
              example: exampleLabel,
              exampleFound: !example.missing,
              used: codeNames,
              missing: missing.map((name) => ({
                name,
                locations: vars.get(name),
              })),
              unused,
              ok: !failed,
            },
            null,
            2,
          )}\n`,
        );
        return failed ? 1 : 0;
      }

      if (example.missing) {
        write(`No ${exampleLabel} found.\n`);
      }
      if (missing.length > 0) {
        write(`Missing from ${exampleLabel}:\n`);
        for (const name of missing) {
          write(`  - ${name}  ${firstLocation(vars.get(name))}\n`);
        }
      }
      if (unused.length > 0) {
        write(`Unused in ${exampleLabel}:\n`);
        for (const name of unused) {
          write(`  - ${name}\n`);
        }
      }
      if (missing.length === 0 && unused.length === 0) {
        write(
          `All ${codeNames.length} environment variable${codeNames.length === 1 ? "" : "s"} used in code are documented in ${exampleLabel}.\n`,
        );
      } else if (missing.length > 0) {
        write(
          `${missing.length} missing, ${unused.length} unused. Run envdoc sync to update ${exampleLabel}.\n`,
        );
      } else if (values.strict) {
        write(`${missing.length} missing, ${unused.length} unused.\n`);
      } else {
        write(
          `${unused.length} unused variable${unused.length === 1 ? "" : "s"} in ${exampleLabel}. Run envdoc sync --prune to remove them.\n`,
        );
      }
      return failed ? 1 : 0;
    }

    // sync
    const { vars } = await scanProject(root, scanOptions);
    const codeNames = [...vars.keys()];
    const result = syncDotenv(example.text, codeNames, {
      prune: values.prune,
    });

    if (values.json) {
      write(
        `${JSON.stringify(
          {
            example: exampleLabel,
            added: result.added,
            removed: result.removed,
            changed: result.changed,
            dryRun: values["dry-run"],
            written: result.changed && !values["dry-run"],
          },
          null,
          2,
        )}\n`,
      );
      return 0;
    }

    if (!result.changed) {
      write(`${exampleLabel} is already up to date.\n`);
      return 0;
    }

    if (values["dry-run"]) {
      if (result.added.length > 0) {
        write(
          `Would add ${result.added.length} variable${result.added.length === 1 ? "" : "s"} to ${exampleLabel}: ${result.added.join(", ")}\n`,
        );
      }
      if (result.removed.length > 0) {
        write(
          `Would remove ${result.removed.length} unused variable${result.removed.length === 1 ? "" : "s"} from ${exampleLabel}: ${result.removed.join(", ")}\n`,
        );
      }
      write(`Would update ${exampleLabel}.\n`);
      return 0;
    }

    await writeFile(examplePath, result.content, "utf8");
    if (result.added.length > 0) {
      write(
        `Added ${result.added.length} variable${result.added.length === 1 ? "" : "s"} to ${exampleLabel}: ${result.added.join(", ")}\n`,
      );
    }
    if (result.removed.length > 0) {
      write(
        `Removed ${result.removed.length} unused variable${result.removed.length === 1 ? "" : "s"} from ${exampleLabel}: ${result.removed.join(", ")}\n`,
      );
    }
    write(`Updated ${exampleLabel}.\n`);
    return 0;
  } catch (error) {
    writeError(`envdoc: ${error.message}\n`);
    return 2;
  }
}
