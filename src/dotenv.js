const ENTRY_PATTERN = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

export function parseDotenv(text) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(ENTRY_PATTERN);
    if (match) {
      entries.push({ key: match[1], lineIndex: index });
    }
  }
  return entries;
}

export function getDotenvKeys(text) {
  return new Set(parseDotenv(text).map((entry) => entry.key));
}

export function diffDotenv(text, codeNames) {
  const documented = getDotenvKeys(text);
  const used = new Set(codeNames);
  const missing = [...used].filter((name) => !documented.has(name)).sort();
  const unused = [...documented].filter((name) => !used.has(name)).sort();
  return { missing, unused };
}

export function syncDotenv(text, codeNames, { prune = false } = {}) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const rawLines = text === "" ? [] : text.split(/\r?\n/);
  const trailingEmpty =
    rawLines.length > 0 && rawLines[rawLines.length - 1] === "";
  const lines = trailingEmpty ? rawLines.slice(0, -1) : [...rawLines];

  const used = new Set(codeNames);
  const removed = [];
  let workingLines = lines;

  if (prune) {
    workingLines = [];
    for (const line of lines) {
      const match = line.match(ENTRY_PATTERN);
      if (match && !used.has(match[1])) {
        removed.push(match[1]);
        continue;
      }
      workingLines.push(line);
    }
  }

  const existing = getDotenvKeys(workingLines.join("\n"));
  const added = [...used].filter((name) => !existing.has(name)).sort();

  if (added.length === 0 && removed.length === 0) {
    return { content: text, added, removed, changed: false };
  }

  if (added.length > 0) {
    if (
      workingLines.length > 0 &&
      workingLines[workingLines.length - 1].trim() !== ""
    ) {
      workingLines.push("");
    }
    for (const name of added) {
      workingLines.push(`${name}=`);
    }
  }

  const content = `${workingLines.join(eol)}${eol}`;
  return { content, added, removed, changed: true };
}
