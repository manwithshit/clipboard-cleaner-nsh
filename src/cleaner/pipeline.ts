/**
 * Conservative clipboard cleaning pipeline.
 *
 * 100% behavioral parity port of `manwithshit/clipboard-cleaner`'s
 * `clipboard_cleaner/cleaner/pipeline.py`, designed for Claude Code / Ghostty
 * terminal copies pasted into IM tools (WeChat, Feishu/Lark, Slack, Discord).
 */

import type { ArtifactKind, CleanOptions } from "../types";

// --- Regular Expressions ---

const BORDER_CHARS_RE =
  /^[─━│┃┌┏┐┓└┗┘┛├┝┤┞┟┠┡┢┣┥┦┧┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋═║\s+\-|+]*$/;

const IS_BORDER_RE =
  /^[─━│┃┌┏┐┓└┗┘┛├┝┤┥┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋═║\s+\-|]+$/;

const BOX_DRAWING_RUN_RE =
  /[─━│┃┌┏┐┓└┗┘┛├┝┤┞┟┠┡┢┣┥┦┧┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋═║]{3,}/;

const HAS_CJK_RE = /[\u4e00-\u9fff]/;

const FENCE_RE = /^\s*(```|~~~)/;

const UNORDERED_LIST_RE = /^(\s*)([-*•])\s/;
const ORDERED_LIST_RE = /^(\s*)\d+[.、)\]]\s/;

const HEADING_RE = /^#{1,6}\s+/;

const TABLE_ROW_RE = /^\s*\|.*\|/;

const STRONG_TERMINATOR_RE = /[。！？.!?:：]$/;

const MULTI_BLANK_RE = /\n{3,}/g;

// --- IM Inline Markdown Transformation ---

const INLINE_CODE_RE = /`([^`\n]+)`/g;
const BOLD_STAR_RE = /\*\*([^*\n]+?)\*\*/g;
const BOLD_UNDER_RE = /__([^_\n]+?)__/g;
const LINK_RE = /\[([^\]\n]+)\]\(([^)\n]+)\)/g;
// Python 3 `\w` matches Unicode letters/digits/underscore; replicate via \p{L}\p{N}_
const ITALIC_STAR_RE =
  /(?<![*\p{L}\p{N}_])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![*\p{L}\p{N}_])/gu;
const ITALIC_UNDER_RE =
  /(?<![_\p{L}\p{N}_])_(?!\s)([^_\n]+?)(?<!\s)_(?![_\p{L}\p{N}_])/gu;
const HEADING_LINE_RE = /^(\s*)#{1,6}\s+(.+?)\s*#*\s*$/;

const PLACEHOLDER_OPEN = "\uE000";
const PLACEHOLDER_CLOSE = "\uE001";
const PLACEHOLDER_RESTORE_RE = new RegExp(
  `${PLACEHOLDER_OPEN}(\\d+)${PLACEHOLDER_CLOSE}`,
  "g",
);

// --- Quotes, Callouts, Claude Code Prefixes, YAML Frontmatter ---

const NESTED_QUOTE_RE = /^(\s*)((?:[│｜|>▎] ?)+)/;
const SINGLE_DECOR_RE = /[│｜|>▎]\s*/g;
const CODE_DECOR_RE = /^(\s*)((?:[│｜|>▎] ?)+)(.*)$/;
const DECOR_CHAR_GLOBAL_RE = /[│｜|>▎]/g;

const QUOTE_MARKER_RE = /^〔引([⁰¹²³⁴⁵⁶⁷⁸⁹]*)〕/;
const OBSIDIAN_CALLOUT_RE = /^\[![a-zA-Z]+\]\s*/;
const CC_PREFIX_MARKER_RE = /^([⏺⎿])\s*/;

const FRONTMATTER_DELIM_RE = /^\s*---\s*$/;
const PSEUDO_FRONTMATTER_HEAD_RE = /^\s*---\s*["']?[\p{L}\p{N}_-]+["']?\s*:/u;
const YAML_KEY_LINE_RE = /^\s*["']?[\p{L}\p{N}_.-]+["']?\s*:/u;
const YAML_CONT_LINE_RE = /^\s+\S/;
const YAML_COMMENT_LINE_RE = /^\s*#/;

const DECORATED_FENCE_RE = /^\s*[│┃|｜>▎]\s*(```|~~~)/;
const QUOTED_BOX_TABLE_RE = /^(\s*)((?:[>▎|｜]\s*)+)(│.*│)\s*$/;

const SMALL_ENGLISH_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "it", "this", "that", "for",
  "and", "but", "or", "not", "have", "has", "had", "do", "does", "did",
  "will", "would", "could", "should", "may", "might", "must", "can", "with",
  "without", "from", "by", "at", "on", "in", "of", "to",
]);

const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUPERSCRIPT_TO_DIGIT: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
};

const BOX_DATA_OPEN = new Set(["│", "┃"]);
const BOX_BORDER_OPEN = new Set(["┌", "┏", "├", "┝", "└", "┗"]);
const BOX_BORDER_CLOSE = new Set(["┐", "┓", "┤", "┥", "┘", "┛"]);
const BOX_BORDER_MIDDLE = new Set(["├", "┝"]);
const BOX_BORDER_INNER = new Set([
  ..."─━═│┃┌┏┐┓└┗┘┛├┝┤┥┨┩┪┫┬┭┮┯┰┱┲┳┴┵┶┷┸┹┺┻┼┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋║",
]);
const BOX_TABLE_OPENERS = new Set([...BOX_DATA_OPEN, ...BOX_BORDER_OPEN]);
const BOX_TABLE_CLOSERS = new Set([...BOX_DATA_OPEN, ...BOX_BORDER_CLOSE]);
const NEW_ROW_STARTERS = new Set(["┌", "┏", "├", "┝", "└", "┗"]);

type BlockType =
  | "code"
  | "list"
  | "heading"
  | "table"
  | "quote"
  | "blank"
  | "normal";

function countChar(str: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) count++;
  }
  return count;
}

function lstripSpaces(line: string): string {
  let i = 0;
  while (i < line.length && line[i] === " ") i++;
  return line.slice(i);
}

function stripOuterPipes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === "|") start++;
  while (end > start && text[end - 1] === "|") end--;
  return text.slice(start, end);
}

function isAsciiLetter(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isUpperCaseChar(ch: string): boolean {
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
}

function isCjkChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x4e00 && code <= 0x9fff;
}

function isCjkOrPunctuation(ch: string): boolean {
  return isCjkChar(ch) || "，。！？；：、）】』」》〉’”".includes(ch);
}

function isWhitespaceChar(ch: string): boolean {
  return /\s/.test(ch);
}

function formatQuoteMarker(level: number): string {
  if (level <= 0) return "";
  if (level === 1) return "〔引〕";
  const sup = String(level)
    .split("")
    .map((d) => SUPERSCRIPT_DIGITS[Number(d)] ?? d)
    .join("");
  return `〔引${sup}〕`;
}

function transformInline(text: string, enabled: boolean): string {
  if (!text || !enabled) return text;

  const stash: string[] = [];
  let out = text.replace(INLINE_CODE_RE, (_m, inner: string) => {
    const idx = stash.length;
    stash.push(inner);
    return `${PLACEHOLDER_OPEN}${idx}${PLACEHOLDER_CLOSE}`;
  });

  out = out.replace(BOLD_STAR_RE, "【$1】");
  out = out.replace(BOLD_UNDER_RE, "【$1】");
  out = out.replace(LINK_RE, "$1 ($2)");
  out = out.replace(ITALIC_STAR_RE, "$1");
  out = out.replace(ITALIC_UNDER_RE, "$1");

  out = out.replace(PLACEHOLDER_RESTORE_RE, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return `「${stash[idx] ?? ""}」`;
  });

  return out;
}

function transformHeadingLine(line: string, imInline: boolean): string {
  if (!imInline) return line;
  const match = HEADING_LINE_RE.exec(line);
  if (!match) return line;
  return `${match[1]}【${match[2]}】`;
}

function classifyLine(line: string, inCodeBlock: boolean): BlockType {
  if (inCodeBlock) return "code";
  const stripped = line.trim();
  if (!stripped) return "blank";
  if (FENCE_RE.test(stripped)) return "code";
  if (HEADING_RE.test(stripped)) return "heading";
  if (TABLE_ROW_RE.test(line)) return "table";
  if (UNORDERED_LIST_RE.test(line) || ORDERED_LIST_RE.test(line)) return "list";
  return "normal";
}

function stripCcPrefix(lines: string[]): string[] {
  return lines.map((line) => line.replace(CC_PREFIX_MARKER_RE, ""));
}

function looksLikeYamlFrontmatter(bodyLines: string[]): boolean {
  if (bodyLines.length === 0) return false;

  let hasKeyValue = false;
  let lastWasKey = false;
  let lastWasEmptyKey = false;

  for (const line of bodyLines) {
    const stripped = line.trim();
    if (!stripped) {
      lastWasKey = false;
      lastWasEmptyKey = false;
      continue;
    }
    if (YAML_COMMENT_LINE_RE.test(line)) {
      continue;
    }
    if (YAML_KEY_LINE_RE.test(line)) {
      hasKeyValue = true;
      lastWasKey = true;
      const colonIdx = stripped.indexOf(":");
      lastWasEmptyKey = stripped.slice(colonIdx + 1).trim().length === 0;
      continue;
    }
    if (lastWasKey && YAML_CONT_LINE_RE.test(line)) {
      continue;
    }
    if (lastWasEmptyKey) {
      lastWasEmptyKey = false;
      lastWasKey = false;
      continue;
    }
    return false;
  }

  return hasKeyValue;
}

function stripFrontmatter(lines: string[]): string[] {
  if (lines.length === 0) return lines;

  if (FRONTMATTER_DELIM_RE.test(lines[0].trim())) {
    for (let i = 1; i < lines.length; i++) {
      if (FRONTMATTER_DELIM_RE.test(lines[i].trim())) {
        const body = lines.slice(1, i);
        if (looksLikeYamlFrontmatter(body)) {
          return lines.slice(i + 1);
        }
        return [...body, ...lines.slice(i + 1)];
      }
    }
    return lines;
  }

  if (PSEUDO_FRONTMATTER_HEAD_RE.test(lines[0])) {
    let end = lines.length;
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) {
        end = i;
        break;
      }
    }

    const firstLineBody = lines[0].replace(/^\s*---\s*/, "");
    const body = [firstLineBody, ...lines.slice(1, end)];

    if (looksLikeYamlFrontmatter(body)) {
      if (end < lines.length) {
        return lines.slice(end + 1);
      }
      return [];
    }

    return [firstLineBody, ...lines.slice(1)];
  }

  return lines;
}

function processCallout(text: string): string {
  const match = OBSIDIAN_CALLOUT_RE.exec(text);
  if (!match) return text;
  const label = text.slice(match[0].length).trim();
  return label ? `## ${label}` : "";
}

function stripDecorations(line: string): [string, number] {
  const stripped = line.trim();

  const quoteMatch = NESTED_QUOTE_RE.exec(line);
  if (quoteMatch) {
    const decor = quoteMatch[2];
    const restAfterDecor = line.slice(quoteMatch[0].length);
    const restStripped = restAfterDecor.trim();

    if (countChar(restStripped, "|") >= 1 && restStripped.endsWith("|")) {
      return [line, 0];
    }

    const indent = quoteMatch[1];
    const decorMatches = decor.match(SINGLE_DECOR_RE);
    const level = decorMatches ? decorMatches.length : 0;
    let rest = restAfterDecor;

    if (OBSIDIAN_CALLOUT_RE.test(rest.trimStart())) {
      rest = processCallout(rest.trimStart());
      return [indent + rest, level];
    }

    const restLstripped = rest.trimStart();
    const isStructural =
      FENCE_RE.test(restLstripped) ||
      HEADING_RE.test(restLstripped) ||
      UNORDERED_LIST_RE.test(restLstripped) ||
      ORDERED_LIST_RE.test(restLstripped) ||
      restLstripped.startsWith("|");

    if (isStructural) {
      return [indent + rest, level];
    }

    const marker = formatQuoteMarker(level);
    return [indent + marker + rest, level];
  }

  if (
    stripped.startsWith("|") &&
    stripped.endsWith("|") &&
    stripped.length > 2
  ) {
    return [line, 0];
  }
  if (countChar(stripped, "|") >= 2) {
    return [line, 0];
  }

  if (OBSIDIAN_CALLOUT_RE.test(stripped)) {
    return [processCallout(stripped), 0];
  }

  return [line, 0];
}

function stripCodeDecorations(line: string): [string, number] {
  const match = CODE_DECOR_RE.exec(line);
  if (!match) return [line, 0];
  const indent = match[1];
  const decor = match[2];
  const rest = match[3];
  const matches = decor.match(DECOR_CHAR_GLOBAL_RE);
  return [indent + rest, matches ? matches.length : 0];
}

function isBorderLine(line: string): boolean {
  const stripped = line.trim();
  if (stripped.length < 3) return false;
  if (stripped.startsWith("|") && stripped.endsWith("|")) return false;
  return IS_BORDER_RE.test(stripped);
}

function shouldKeepBreak(prevLine: string, nextLine: string): boolean {
  const prevStripped = prevLine.trim();
  const nextStripped = nextLine.trim();

  if (!prevStripped || !nextStripped) return true;
  if (STRONG_TERMINATOR_RE.test(prevStripped)) return true;

  if (
    FENCE_RE.test(nextStripped) ||
    HEADING_RE.test(nextStripped) ||
    UNORDERED_LIST_RE.test(nextLine) ||
    ORDERED_LIST_RE.test(nextLine) ||
    nextStripped.startsWith("|") ||
    nextStripped.startsWith("- - -") ||
    nextStripped.startsWith("---")
  ) {
    return true;
  }

  const lastChar = prevStripped[prevStripped.length - 1];
  if (isCjkChar(lastChar)) {
    return false;
  }

  if (nextStripped.length > 1 && isUpperCaseChar(nextStripped[0])) {
    const parts = nextStripped.split(/\s+/);
    const lowerFirst = parts.length > 0 ? parts[0].toLowerCase() : "";
    if (!SMALL_ENGLISH_WORDS.has(lowerFirst)) {
      return true;
    }
  }

  if (/^\d+\.\s/.test(nextStripped)) {
    return true;
  }

  if (prevStripped.length <= 3 && nextStripped.length <= 3) {
    return false;
  }

  return false;
}

function mergeHardWraps(lines: string[]): string[] {
  if (lines.length === 0) return [];

  const result: string[] = [];
  let current = lines[0];

  for (let i = 1; i < lines.length; i++) {
    const nextLine = lines[i];
    if (shouldKeepBreak(current, nextLine)) {
      result.push(current);
      current = nextLine;
    } else if (current && nextLine) {
      const firstCjk = isCjkOrPunctuation(nextLine[0]);
      const lastChar = current[current.length - 1];
      const lastAsciiAlpha = isAsciiLetter(lastChar);
      if (firstCjk && !lastAsciiAlpha) {
        current = current + nextLine;
      } else if (lastChar !== " " && nextLine[0] !== " ") {
        current = `${current} ${nextLine}`;
      } else {
        current = current + nextLine;
      }
    } else {
      current = current + nextLine;
    }
  }

  result.push(current);
  return result;
}

function unwrapNestedQuote(line: string): [string, number] {
  const stripped = line.trim();
  const match = QUOTE_MARKER_RE.exec(stripped);
  if (!match) return [stripped, 0];
  const sup = match[1];
  let level = 1;
  if (sup) {
    const digits = sup
      .split("")
      .map((c) => SUPERSCRIPT_TO_DIGIT[c] ?? c)
      .join("");
    level = Number.parseInt(digits, 10) || 1;
  }
  return [stripped.slice(match[0].length), level];
}

function mergeNestedQuoteGroup(lines: string[]): string[] {
  const pairs = lines
    .filter((l) => l.trim().length > 0)
    .map((l) => unwrapNestedQuote(l));
  if (pairs.length === 0) return [];

  const result: string[] = [];
  let i = 0;
  while (i < pairs.length) {
    const [text, level] = pairs[i];
    if (level === 0) {
      result.push(text);
      i++;
      continue;
    }
    const chunk = [text];
    let j = i + 1;
    while (j < pairs.length && pairs[j][1] === level) {
      chunk.push(pairs[j][0]);
      j++;
    }
    const merged = mergeHardWraps(chunk);
    const marker = formatQuoteMarker(level);
    for (const m of merged) {
      result.push(marker + m);
    }
    i = j;
  }
  return result;
}

function detectCommonIndent(lines: string[]): number {
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim()) {
      const stripped = line.length - line.trimStart().length;
      if (stripped < minIndent) minIndent = stripped;
    }
  }
  return minIndent === Infinity ? 0 : minIndent;
}

function removeCommonIndent(lines: string[], indent: number): string[] {
  if (indent <= 0) return lines;
  return lines.map((line) => {
    if (line.trim()) {
      return line.length >= indent ? line.slice(indent) : line.trimStart();
    }
    return "";
  });
}

function removeContinuationIndent(lines: string[]): string[] {
  if (lines.length < 2) return lines;
  const firstIndent = lines[0].length - lstripSpaces(lines[0]).length;
  if (firstIndent !== 0) return lines;

  const continuationLines = lines.slice(1).filter((l) => l.trim().length > 0);
  if (continuationLines.length === 0) return lines;

  let minContIndent = Infinity;
  for (const line of continuationLines) {
    const ind = line.length - lstripSpaces(line).length;
    if (ind < minContIndent) minContIndent = ind;
  }
  if (minContIndent < 2) return lines;

  return [
    lines[0],
    ...lines.slice(1).map((line) => (line.startsWith("  ") ? line.slice(2) : line)),
  ];
}

function splitMarkdownTableRow(line: string): string[] | null {
  const stripped = line.trim();
  if (!stripped.startsWith("|") || !stripped.endsWith("|")) return null;
  return stripOuterPipes(stripped)
    .split("|")
    .map((cell) => cell.trim());
}

function isMarkdownTableSeparator(cells: string[]): boolean {
  if (cells.length === 0) return false;
  for (const cell of cells) {
    const compact = cell.replace(/ /g, "");
    if (!/^:?-{3,}:?$/.test(compact)) return false;
  }
  return true;
}

function normalizeTableCell(cell: string): string {
  return cell
    .replace(/<br>|<br\/>/g, "；")
    .replace(/\s+/g, " ")
    .trim();
}

function rowsToNarrative(
  headers: string[],
  dataRows: string[][],
): string[] | null {
  const normalizedHeaders = headers.map((h, i) => (h ? h : `列${i + 1}`));
  if (normalizedHeaders.length === 0) return null;

  const result: string[] = [];
  let itemIndex = 1;

  for (const row of dataRows) {
    let cells = row.map((c) => normalizeTableCell(c));
    if (cells.length > normalizedHeaders.length) {
      cells = [
        ...cells.slice(0, normalizedHeaders.length - 1),
        cells.slice(normalizedHeaders.length - 1).join(" "),
      ];
    } else if (cells.length < normalizedHeaders.length) {
      cells = [
        ...cells,
        ...Array<string>(normalizedHeaders.length - cells.length).fill(""),
      ];
    }

    const fields: Array<[string, string]> = [];
    for (let i = 0; i < normalizedHeaders.length; i++) {
      if (cells[i]) {
        fields.push([normalizedHeaders[i], cells[i]]);
      }
    }
    if (fields.length === 0) continue;

    if (result.length > 0) result.push("");
    const [firstHeader, firstCell] = fields[0];
    result.push(`${itemIndex}. ${firstHeader}：${firstCell}`);
    for (let i = 1; i < fields.length; i++) {
      const [h, c] = fields[i];
      result.push(`   ${h}：${c}`);
    }
    itemIndex++;
  }

  return result.length > 0 ? result : null;
}

function tableToNarrative(lines: string[]): string[] | null {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const parsedRows: string[][] = [];
  for (const line of nonEmpty) {
    const row = splitMarkdownTableRow(line);
    if (row === null) return null;
    parsedRows.push(row);
  }
  if (parsedRows.length < 3) return null;

  const headers = parsedRows[0].map((c) => normalizeTableCell(c));
  if (!isMarkdownTableSeparator(parsedRows[1])) return null;

  return rowsToNarrative(headers, parsedRows.slice(2));
}

function fitRowToWidth(row: string[], width: number): string[] {
  if (row.length > width) {
    return [...row.slice(0, width - 1), row.slice(width - 1).join(" ")];
  }
  if (row.length < width) {
    return [...row, ...Array<string>(width - row.length).fill("")];
  }
  return row;
}

function mergeTableCells(base: string[], continuation: string[]): string[] {
  const len = Math.min(base.length, continuation.length);
  const merged: string[] = [];
  for (let i = 0; i < len; i++) {
    const left = base[i].trim();
    const right = continuation[i].trim();
    if (left && right) {
      merged.push(`${left} ${right}`);
    } else {
      merged.push(left || right);
    }
  }
  return merged;
}

function mergeBoxTableLogicalRows(rows: string[][], width: number): string[][] {
  if (rows.length === 0) return [];
  let current = fitRowToWidth(rows[0], width);
  for (let i = 1; i < rows.length; i++) {
    current = mergeTableCells(current, fitRowToWidth(rows[i], width));
  }
  return [current];
}

function mergeBoxTableUnseparatedRows(
  rows: string[][],
  width: number,
): string[][] {
  const logicalRows: string[][] = [];
  let current: string[] | null = null;

  for (const rawRow of rows) {
    const row = fitRowToWidth(rawRow, width);
    if (current === null) {
      current = row;
      continue;
    }

    const currentHasKey = current.length > 0 && current[0].trim().length > 0;
    const rowHasKey = row.length > 0 && row[0].trim().length > 0;

    if (currentHasKey && rowHasKey) {
      logicalRows.push(current);
      current = row;
    } else {
      current = mergeTableCells(current, row);
    }
  }

  if (current !== null) {
    logicalRows.push(current);
  }
  return logicalRows;
}

function isBoxTableLine(line: string): boolean {
  const stripped = line.trim();
  if (stripped.length < 3) return false;
  const first = stripped[0];
  const last = stripped[stripped.length - 1];

  if (BOX_DATA_OPEN.has(first) && BOX_DATA_OPEN.has(last)) {
    return true;
  }

  if (BOX_BORDER_OPEN.has(first) && BOX_BORDER_CLOSE.has(last)) {
    for (const ch of stripped) {
      if (!BOX_BORDER_INNER.has(ch) && !isWhitespaceChar(ch)) {
        return false;
      }
    }
    return true;
  }

  return false;
}

function mergeWrappedQuoteLines(lines: string[]): string[] {
  if (lines.length < 2) return lines;

  const result: string[] = [];
  let i = 0;
  let inCodeBlock = false;
  let codeFenceChar: string | null = null;

  while (i < lines.length) {
    const line = lines[i];

    const fenceMatch =
      FENCE_RE.exec(line.trim()) ?? DECORATED_FENCE_RE.exec(line);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeFenceChar = ch;
      } else if (codeFenceChar === ch) {
        inCodeBlock = false;
        codeFenceChar = null;
      }
      result.push(line);
      i++;
      continue;
    }

    if (inCodeBlock) {
      result.push(line);
      i++;
      continue;
    }

    if (isBoxTableLine(line)) {
      result.push(line);
      i++;
      continue;
    }

    const quoteMatch = NESTED_QUOTE_RE.exec(line);
    if (!quoteMatch) {
      result.push(line);
      i++;
      continue;
    }

    const restStripped = line.slice(quoteMatch[0].length).trim();
    if (
      restStripped &&
      ((countChar(restStripped, "|") >= 1 && restStripped.endsWith("|")) ||
        (countChar(restStripped, "│") >= 1 && restStripped.endsWith("│")))
    ) {
      result.push(line);
      i++;
      continue;
    }

    let merged = line.trimEnd();
    let j = i + 1;
    const maxLookahead = 10;
    while (j < lines.length && j - i <= maxLookahead) {
      const nextLine = lines[j];
      const nextStripped = nextLine.trim();

      if (!nextStripped) break;
      if (NESTED_QUOTE_RE.test(nextLine)) break;
      if (FENCE_RE.test(nextStripped)) break;
      if (isBoxTableLine(nextLine)) break;
      if (UNORDERED_LIST_RE.test(nextLine) || ORDERED_LIST_RE.test(nextLine)) {
        break;
      }
      if (HEADING_RE.test(nextStripped)) break;
      if (BORDER_CHARS_RE.test(nextStripped)) break;

      merged = merged + nextStripped;
      j++;
    }

    result.push(merged);
    i = j;
  }

  return result;
}

function mergeWrappedBoxTableLines(lines: string[]): string[] {
  if (lines.length < 2) return lines;

  const result: string[] = [];
  let i = 0;
  let inCodeBlock = false;
  let codeFenceChar: string | null = null;

  while (i < lines.length) {
    const line = lines[i];

    const fenceMatch =
      FENCE_RE.exec(line.trim()) ?? DECORATED_FENCE_RE.exec(line);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeFenceChar = ch;
      } else if (codeFenceChar === ch) {
        inCodeBlock = false;
        codeFenceChar = null;
      }
      result.push(line);
      i++;
      continue;
    }

    if (inCodeBlock) {
      result.push(line);
      i++;
      continue;
    }

    const stripped = line.trimStart();
    if (!stripped || !BOX_TABLE_OPENERS.has(stripped[0])) {
      result.push(line);
      i++;
      continue;
    }

    const leadingIndent = line.slice(0, line.length - stripped.length);
    let mergedBody = stripped;
    let isComplete = isBoxTableLine(leadingIndent + mergedBody);

    if (!isComplete && BOX_DATA_OPEN.has(stripped[0])) {
      const quoteMatch = NESTED_QUOTE_RE.exec(line);
      if (quoteMatch) {
        const restAfterDecor = line.slice(quoteMatch[0].length);
        let hasSep = false;
        for (const ch of restAfterDecor) {
          if (BOX_DATA_OPEN.has(ch) || ch === "|") {
            hasSep = true;
            break;
          }
        }
        if (!hasSep) {
          result.push(line);
          i++;
          continue;
        }
      }

      const nextIdx = i + 1;
      if (nextIdx >= lines.length) {
        result.push(line);
        i++;
        continue;
      }
      const nextLineStripped = lines[nextIdx].trim();
      let nextHasBoxData = false;
      for (const ch of nextLineStripped) {
        if (BOX_DATA_OPEN.has(ch)) {
          nextHasBoxData = true;
          break;
        }
      }
      if (!nextLineStripped || !nextHasBoxData) {
        result.push(line);
        i++;
        continue;
      }
    }

    let j = i + 1;
    const maxLookahead = 5;

    while (j < lines.length && j - i <= maxLookahead) {
      const nextLine = lines[j];
      const nextStripped = nextLine.trim();

      if (!nextStripped) break;
      if (isBoxTableLine(nextLine)) break;
      if (FENCE_RE.test(nextStripped)) break;

      if (isComplete) {
        if (NEW_ROW_STARTERS.has(nextStripped[0])) break;

        let allBoxOrSpace = true;
        for (const ch of nextStripped) {
          if (!BOX_BORDER_INNER.has(ch) && !isWhitespaceChar(ch)) {
            allBoxOrSpace = false;
            break;
          }
        }
        const isContinuation =
          BOX_TABLE_CLOSERS.has(nextStripped[nextStripped.length - 1]) ||
          allBoxOrSpace;
        if (!isContinuation) break;
      }

      mergedBody = mergedBody.trimEnd() + nextStripped;
      j++;
      isComplete = isBoxTableLine(leadingIndent + mergedBody);
    }

    result.push(leadingIndent + mergedBody);
    i = j;
  }

  return result;
}

function boxTableToNarrative(lines: string[]): string[] | null {
  let header: string[] | null = null;
  let currentGroup: string[][] = [];
  const bodyRows: string[][] = [];
  let width = 0;
  let sawBodySeparator = false;

  const flushGroup = () => {
    if (currentGroup.length > 0) {
      bodyRows.push(...mergeBoxTableLogicalRows(currentGroup, width));
      currentGroup = [];
    }
  };

  for (const line of lines) {
    const stripped = line.trim();
    if (!stripped) continue;

    const first = stripped[0];
    const last = stripped[stripped.length - 1];

    if (BOX_BORDER_OPEN.has(first) && BOX_BORDER_CLOSE.has(last)) {
      if (
        header !== null &&
        currentGroup.length > 0 &&
        BOX_BORDER_MIDDLE.has(first)
      ) {
        flushGroup();
        sawBodySeparator = true;
      }
      continue;
    }

    if (BOX_DATA_OPEN.has(first) && BOX_DATA_OPEN.has(last)) {
      const normalized = stripped.replace(/[│┃]/g, "|");
      const cells = stripOuterPipes(normalized)
        .split("|")
        .map((c) => c.trim());
      if (cells.length > 0) {
        if (header === null) {
          header = cells;
          width = header.length;
        } else {
          currentGroup.push(cells);
        }
      }
    }
  }

  if (currentGroup.length > 0) {
    if (sawBodySeparator) {
      flushGroup();
    } else {
      bodyRows.push(...mergeBoxTableUnseparatedRows(currentGroup, width));
    }
  }

  if (header === null || bodyRows.length === 0) return null;

  const headers = header.map((c) => normalizeTableCell(c));
  return rowsToNarrative(headers, bodyRows);
}

/**
 * Clean raw terminal / Claude Code clipboard text for IM / notes / PR comments.
 */
export function clean(rawText: string, options: CleanOptions = {}): string {
  const imInline = options.imInline ?? true;
  if (!rawText || !rawText.trim()) return "";

  // Step 1: Normalize line endings
  let lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

  // Step 1a: Strip Claude Code bullet prefixes (⏺ ⎿)
  lines = stripCcPrefix(lines);

  // Step 1b: Strip leading YAML frontmatter (standard or pseudo)
  lines = stripFrontmatter(lines);

  // Step 2: Strip trailing whitespace
  lines = lines.map((l) => l.trimEnd());

  // Step 2b: Reassemble narrow-terminal wrapped box-drawing table lines
  lines = mergeWrappedBoxTableLines(lines);

  // Step 2c: Reassemble narrow-terminal wrapped quote lines
  lines = mergeWrappedQuoteLines(lines);

  // Step 3: Classify and group consecutive same-type lines
  let inCodeBlock = false;
  let codeFenceChar: string | null = null;
  let codeBlockDecorated = false;

  const groups: Array<[BlockType, string[]]> = [];
  let currentGroupType: BlockType | null = null;
  let currentGroupLines: string[] = [];

  for (let line of lines) {
    let quoteLevel = 0;
    let lineType: BlockType;

    if (inCodeBlock) {
      if (codeBlockDecorated) {
        [line, quoteLevel] = stripCodeDecorations(line);
      }
      lineType = classifyLine(line, inCodeBlock);
    } else if (isBoxTableLine(line)) {
      lineType = "table";
    } else {
      const quotedBoxMatch = QUOTED_BOX_TABLE_RE.exec(line);
      if (quotedBoxMatch) {
        line = quotedBoxMatch[1] + quotedBoxMatch[3];
        lineType = "table";
      } else {
        [line, quoteLevel] = stripDecorations(line);
        if (isBorderLine(line)) {
          line = "";
        }
        lineType = classifyLine(line, inCodeBlock);
        if (quoteLevel >= 1 && lineType === "normal") {
          lineType = "quote";
        }
      }
    }

    if (lineType === "code") {
      const fenceMatch = FENCE_RE.exec(line.trim());
      if (fenceMatch) {
        const ch = fenceMatch[1][0];
        if (!inCodeBlock) {
          inCodeBlock = true;
          codeFenceChar = ch;
          codeBlockDecorated = quoteLevel > 0;
        } else if (codeFenceChar === ch) {
          inCodeBlock = false;
          codeFenceChar = null;
          codeBlockDecorated = false;
        }
      }
    }

    if (lineType !== currentGroupType) {
      if (currentGroupType !== null) {
        groups.push([currentGroupType, currentGroupLines]);
      }
      currentGroupType = lineType;
      currentGroupLines = [line];
    } else {
      currentGroupLines.push(line);
    }
  }

  if (currentGroupType !== null) {
    groups.push([currentGroupType, currentGroupLines]);
  }

  // Merge indented list continuation groups back into preceding list group
  const mergedGroups: Array<[BlockType, string[]]> = [];
  for (const [groupType, groupLines] of groups) {
    const nonBlank = groupLines.filter((l) => l.trim().length > 0);
    if (
      groupType === "normal" &&
      mergedGroups.length > 0 &&
      mergedGroups[mergedGroups.length - 1][0] === "list" &&
      nonBlank.every((l) => l.startsWith(" ") || l.startsWith("\t"))
    ) {
      mergedGroups[mergedGroups.length - 1] = [
        "list",
        [...mergedGroups[mergedGroups.length - 1][1], ...groupLines],
      ];
    } else {
      mergedGroups.push([groupType, groupLines]);
    }
  }

  // Step 4: Transform each group
  const resultLines: string[] = [];

  for (const [groupType, rawGroupLines] of mergedGroups) {
    if (groupType === "code") {
      let groupLines = rawGroupLines;
      if (groupLines.length > 0) {
        const indent = detectCommonIndent(groupLines);
        if (indent > 0) {
          groupLines = removeCommonIndent(groupLines, indent);
        }
        for (const gl of groupLines) {
          if (imInline && FENCE_RE.test(gl.trim())) {
            continue;
          }
          resultLines.push(gl);
        }
      }
    } else if (groupType === "blank") {
      resultLines.push("");
    } else if (
      groupType === "list" ||
      groupType === "heading" ||
      groupType === "table" ||
      groupType === "quote"
    ) {
      const indent = detectCommonIndent(rawGroupLines);
      const processed =
        indent >= 2 ? removeCommonIndent(rawGroupLines, indent) : rawGroupLines;

      if (groupType === "table") {
        let narrative = tableToNarrative(processed);
        if (narrative === null) {
          narrative = boxTableToNarrative(processed);
        }

        let rows: string[];
        if (narrative !== null) {
          rows = narrative;
        } else if (processed.some((p) => isBoxTableLine(p))) {
          rows = [];
          for (const p of processed) {
            const stripped = p.trim();
            if (!stripped) continue;
            const first = stripped[0];
            const last = stripped[stripped.length - 1];
            if (BOX_BORDER_OPEN.has(first) && BOX_BORDER_CLOSE.has(last)) {
              continue;
            }
            if (BOX_DATA_OPEN.has(first) && BOX_DATA_OPEN.has(last)) {
              const normalized = stripped.replace(/[│┃]/g, "|");
              const cells = stripOuterPipes(normalized)
                .split("|")
                .map((c) => c.trim())
                .filter((c) => c.length > 0);
              if (cells.length > 0) {
                rows.push(cells.join(" "));
              }
            } else {
              rows.push(p);
            }
          }
        } else {
          rows = processed;
        }

        for (const r of rows) {
          resultLines.push(transformInline(r, imInline));
        }
      } else if (groupType === "list") {
        const merged: string[] = [];
        for (const pl of processed) {
          if (UNORDERED_LIST_RE.test(pl) || ORDERED_LIST_RE.test(pl)) {
            merged.push(pl);
          } else if (pl.trim() && merged.length > 0) {
            merged[merged.length - 1] = `${merged[merged.length - 1]} ${pl.trim()}`;
          } else if (pl.trim()) {
            merged.push(pl);
          }
        }
        for (const m of merged) {
          resultLines.push(transformInline(m, imInline));
        }
      } else if (groupType === "heading") {
        for (const pl of processed) {
          const transformed = transformHeadingLine(pl, imInline);
          resultLines.push(transformInline(transformed, imInline));
        }
      } else {
        // quote
        const mergedQuotes = mergeNestedQuoteGroup(processed);
        for (const q of mergedQuotes) {
          resultLines.push(transformInline(q, imInline));
        }
      }
    } else if (groupType === "normal") {
      const nonBlank = rawGroupLines.filter((l) => l.trim().length > 0);
      if (nonBlank.length > 0) {
        const indent = detectCommonIndent(nonBlank);
        let dedented = removeCommonIndent(nonBlank, indent);
        dedented = removeContinuationIndent(dedented);
        const merged = mergeHardWraps(dedented);
        for (const m of merged) {
          resultLines.push(transformInline(m, imInline));
        }
      }
    }
  }

  // Step 5 & 6: Compress blank lines and trim outer whitespace
  return resultLines.join("\n").replace(MULTI_BLANK_RE, "\n\n").trim();
}

/**
 * Inspect which terminal/Claude Code formatting artifacts are present in text.
 * Matches all 8 rules of Python `has_format_artifacts`.
 */
export function detectArtifacts(text: string): ArtifactKind[] {
  if (!text) return [];

  const lines = text.split("\n");
  const nonBlank = lines.filter((l) => l.trim().length > 0);
  if (nonBlank.length < 1) return [];

  const found: ArtifactKind[] = [];

  // 1. Common indent >= 2 spaces across all non-blank lines
  let minIndent = Infinity;
  for (const l of nonBlank) {
    const ind = l.length - l.trimStart().length;
    if (ind < minIndent) minIndent = ind;
  }
  if (minIndent >= 2) {
    found.push("common_indent");
  }

  // 2. First line unindented + at least one continuation line indented >= 2 spaces
  if (nonBlank.length >= 2) {
    const firstIndent = nonBlank[0].length - lstripSpaces(nonBlank[0]).length;
    let continuationCount = 0;
    for (let i = 1; i < nonBlank.length; i++) {
      const ind = nonBlank[i].length - lstripSpaces(nonBlank[i]).length;
      if (ind >= 2) continuationCount++;
    }
    if (firstIndent === 0 && continuationCount >= 1) {
      found.push("continuation_indent");
    }
  }

  // 3. Leading quote / pipe decoration
  const quotePrefixes = ["> ", "▎ ", "| ", "｜ ", "│ ", "│", ">"];
  for (const line of nonBlank) {
    const stripped = line.trimStart();
    if (quotePrefixes.some((p) => stripped.startsWith(p))) {
      found.push("quote_decor");
      break;
    }
  }

  // 4. >= 3 consecutive box-drawing chars anywhere
  if (BOX_DRAWING_RUN_RE.test(text)) {
    found.push("box_drawing");
  }

  // 5. Claude Code output markers ⏺ / ⎿
  if (text.includes("⏺") || text.includes("⎿")) {
    found.push("cc_marker");
  }

  // 6. Trailing spaces (>= 2) or trailing tab
  for (const line of lines) {
    if (line.endsWith("  ") || line.endsWith("\t")) {
      found.push("trailing_whitespace");
      break;
    }
  }

  // 7. Code block fence
  for (const line of nonBlank) {
    const t = line.trim();
    if (t.startsWith("```") || t.startsWith("~~~")) {
      found.push("code_fence");
      break;
    }
  }

  // 8. Fallback: >= 3 non-blank lines containing CJK
  if (nonBlank.length >= 3 && HAS_CJK_RE.test(text)) {
    found.push("cjk_multiline");
  }

  return found;
}

/**
 * Ghost-capture filter: returns true iff text carries terminal / Claude Code
 * formatting artifacts and should be captured into the cleaner panel.
 */
export function hasFormatArtifacts(text: string): boolean {
  return detectArtifacts(text).length > 0;
}
