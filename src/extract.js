const PROCESS_RUNTIME_VARS = new Set(["NODE_ENV"]);
const VITE_RUNTIME_VARS = new Set(["MODE", "BASE_URL", "PROD", "DEV", "SSR"]);

const ENV_OBJECTS = [
  { text: "process.env", kind: "process" },
  { text: "import.meta.env", kind: "import" },
];

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isIdentifierStart(character) {
  return character !== undefined && /[A-Za-z_$]/.test(character);
}

function isIdentifierPart(character) {
  return character !== undefined && /[A-Za-z0-9_$]/.test(character);
}

function buildLineStarts(source) {
  const starts = [0];
  for (let index = 0; index < source.length; index++) {
    if (source.charCodeAt(index) === 10) {
      starts.push(index + 1);
    }
  }
  return starts;
}

function positionAt(starts, index) {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= index) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const lineIndex = low - 1;
  return { line: lineIndex + 1, column: index - starts[lineIndex] + 1 };
}

function skipString(source, start, end) {
  const quote = source[start];
  let index = start + 1;
  while (index < end) {
    const character = source[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === quote) {
      return index + 1;
    }
    index++;
  }
  return end;
}

function skipLineComment(source, start, end) {
  let index = start + 2;
  while (index < end && source[index] !== "\n") {
    index++;
  }
  return index;
}

function skipBlockComment(source, start, end) {
  let index = start + 2;
  while (index < end) {
    if (source[index] === "*" && source[index + 1] === "/") {
      return index + 2;
    }
    index++;
  }
  return end;
}

function skipTemplateRaw(source, start, end) {
  let index = start + 1;
  while (index < end) {
    const character = source[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === "`") {
      return index + 1;
    }
    if (character === "$" && source[index + 1] === "{") {
      const close = findMatchingBrace(source, index + 2, end);
      index = close + 1;
      continue;
    }
    index++;
  }
  return end;
}

function findMatchingBrace(source, start, end) {
  let depth = 1;
  let index = start;
  while (index < end) {
    const character = source[index];
    if (character === "/" && source[index + 1] === "/") {
      index = skipLineComment(source, index, end);
      continue;
    }
    if (character === "/" && source[index + 1] === "*") {
      index = skipBlockComment(source, index, end);
      continue;
    }
    if (character === "'" || character === '"') {
      index = skipString(source, index, end);
      continue;
    }
    if (character === "`") {
      index = skipTemplateRaw(source, index, end);
      continue;
    }
    if (character === "{") {
      depth++;
    } else if (character === "}") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
    index++;
  }
  return end;
}

function maskNonCode(source) {
  const characters = source.split("");
  const blank = (start, end) => {
    for (let index = start; index < end; index++) {
      if (characters[index] !== "\n" && characters[index] !== "\r") {
        characters[index] = " ";
      }
    }
  };

  let index = 0;
  const end = source.length;
  while (index < end) {
    const character = source[index];
    if (character === "/" && source[index + 1] === "/") {
      const next = skipLineComment(source, index, end);
      blank(index, next);
      index = next;
      continue;
    }
    if (character === "/" && source[index + 1] === "*") {
      const next = skipBlockComment(source, index, end);
      blank(index, next);
      index = next;
      continue;
    }
    if (character === "'" || character === '"') {
      const next = skipString(source, index, end);
      blank(index, next);
      index = next;
      continue;
    }
    if (character === "`") {
      const next = skipTemplateRaw(source, index, end);
      blank(index, next);
      index = next;
      continue;
    }
    index++;
  }

  return characters.join("");
}

export function extractEnvVars(source, { includeRuntime = false } = {}) {
  const lineStarts = buildLineStarts(source);
  const results = [];
  const seen = new Set();

  const add = (name, kind, index) => {
    if (!IDENTIFIER.test(name)) {
      return;
    }
    if (!includeRuntime) {
      if (kind === "process" && PROCESS_RUNTIME_VARS.has(name)) {
        return;
      }
      if (kind === "import" && VITE_RUNTIME_VARS.has(name)) {
        return;
      }
    }
    const { line, column } = positionAt(lineStarts, index);
    const key = `${line}:${column}:${name}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    results.push({ name, line, column });
  };

  const readAccess = (position, end) => {
    let index = position;
    while (index < end && /\s/.test(source[index])) {
      index++;
    }

    if (source[index] === "?" && source[index + 1] === ".") {
      index += 2;
      while (index < end && /\s/.test(source[index])) {
        index++;
      }
    } else if (source[index] === ".") {
      index++;
      while (index < end && /\s/.test(source[index])) {
        index++;
      }
    }

    if (source[index] === "[") {
      index++;
      while (index < end && /\s/.test(source[index])) {
        index++;
      }
      const quote = source[index];
      if (quote !== "'" && quote !== '"') {
        return undefined;
      }
      const nameStart = index + 1;
      let cursor = nameStart;
      while (cursor < end && source[cursor] !== quote) {
        if (source[cursor] === "\\") {
          return undefined;
        }
        cursor++;
      }
      if (source[cursor] !== quote) {
        return undefined;
      }
      const name = source.slice(nameStart, cursor);
      cursor++;
      while (cursor < end && /\s/.test(source[cursor])) {
        cursor++;
      }
      if (source[cursor] !== "]") {
        return undefined;
      }
      return { name, end: cursor + 1 };
    }

    if (!isIdentifierStart(source[index])) {
      return undefined;
    }
    const nameStart = index;
    index++;
    while (index < end && isIdentifierPart(source[index])) {
      index++;
    }
    return { name: source.slice(nameStart, index), end: index };
  };

  const scanTemplate = (position, end) => {
    let index = position + 1;
    while (index < end) {
      const character = source[index];
      if (character === "\\") {
        index += 2;
        continue;
      }
      if (character === "`") {
        return index + 1;
      }
      if (character === "$" && source[index + 1] === "{") {
        const close = findMatchingBrace(source, index + 2, end);
        scanCode(index + 2, close);
        index = close + 1;
        continue;
      }
      index++;
    }
    return end;
  };

  const scanCode = (start, end) => {
    let index = start;
    while (index < end) {
      const character = source[index];
      if (character === "/" && source[index + 1] === "/") {
        index = skipLineComment(source, index, end);
        continue;
      }
      if (character === "/" && source[index + 1] === "*") {
        index = skipBlockComment(source, index, end);
        continue;
      }
      if (character === "'" || character === '"') {
        index = skipString(source, index, end);
        continue;
      }
      if (character === "`") {
        index = scanTemplate(index, end);
        continue;
      }

      let matched = false;
      for (const object of ENV_OBJECTS) {
        if (!source.startsWith(object.text, index)) {
          continue;
        }
        const before = source[index - 1];
        if (
          before !== undefined &&
          (isIdentifierPart(before) || before === ".")
        ) {
          continue;
        }
        const after = index + object.text.length;
        if (isIdentifierPart(source[after])) {
          continue;
        }
        const access = readAccess(after, end);
        if (access) {
          add(access.name, object.kind, index);
          index = access.end;
        } else {
          index = after;
        }
        matched = true;
        break;
      }
      if (matched) {
        continue;
      }
      index++;
    }
  };

  scanCode(0, source.length);

  // Destructured access: `const { PORT, DB_URL: databaseUrl } = process.env`
  const masked = maskNonCode(source);
  const destructurePattern =
    /\{([^{}]*)\}\s*=\s*(process\.env|import\.meta\.env)\b/g;
  for (const match of masked.matchAll(destructurePattern)) {
    const kind = match[2] === "process.env" ? "process" : "import";
    const body = match[1];
    const bodyStart = match.index + 1;
    let offset = 0;
    for (const part of body.split(",")) {
      const leadingSpaces = part.length - part.trimStart().length;
      const cleaned = part.trim();
      if (cleaned && !cleaned.startsWith("...")) {
        const keyMatch = cleaned.match(/^([A-Za-z_$][A-Za-z0-9_$]*)/);
        if (keyMatch) {
          add(keyMatch[1], kind, bodyStart + offset + leadingSpaces);
        }
      }
      offset += part.length + 1;
    }
  }

  results.sort(
    (left, right) =>
      left.line - right.line ||
      left.column - right.column ||
      left.name.localeCompare(right.name),
  );
  return results;
}
