import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractEnvVars } from "./extract.js";
import { collectSourceFiles } from "./files.js";

export async function scanProject(root, options = {}) {
  const files = await collectSourceFiles(root, options);
  const vars = new Map();

  for (const file of files) {
    const source = await readFile(file, "utf8");
    const occurrences = extractEnvVars(source, options);
    const relativeFile = path.relative(root, file).split(path.sep).join("/");
    for (const occurrence of occurrences) {
      const locations = vars.get(occurrence.name) ?? [];
      locations.push({
        file: relativeFile,
        line: occurrence.line,
        column: occurrence.column,
      });
      vars.set(occurrence.name, locations);
    }
  }

  const sorted = new Map(
    [...vars.entries()].sort(([left], [right]) => left.localeCompare(right)),
  );
  for (const locations of sorted.values()) {
    locations.sort(
      (left, right) =>
        left.file.localeCompare(right.file) || left.line - right.line,
    );
  }

  return { filesScanned: files.length, vars: sorted };
}
