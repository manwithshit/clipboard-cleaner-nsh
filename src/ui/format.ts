import type { ArtifactKind } from "../types";

export function singleLinePreview(text: string, maxChars = 72): string {
  if (maxChars <= 0) return "";
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxChars) return collapsed;
  if (maxChars === 1) return "…";
  return `${collapsed.slice(0, maxChars - 1)}…`;
}

export function multiLinePreview(text: string, maxLines = 2, maxChars = 110): string {
  if (maxChars <= 0 || maxLines <= 0) return "";
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, maxLines);
  const joined = lines.join(" / ");
  if (joined.length <= maxChars) return joined;
  if (maxChars === 1) return "…";
  return `${joined.slice(0, maxChars - 1)}…`;
}

export function countLines(text: string): number {
  if (!text) return 0;
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").length;
}

export function formatStats(raw: string, cleaned: string): string {
  const rawLines = countLines(raw);
  const cleanLines = countLines(cleaned);
  const savedChars = raw.length - cleaned.length;
  const charPart =
    savedChars > 0
      ? `-${savedChars} chars`
      : savedChars < 0
        ? `+${Math.abs(savedChars)} chars`
        : "same len";
  return `${rawLines}→${cleanLines} lines · ${charPart}`;
}

export function formatRelativeTime(createdAt: number, now: number): string {
  const deltaSec = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (deltaSec < 5) return "just now";
  if (deltaSec < 60) return `${deltaSec}s ago`;
  const min = Math.floor(deltaSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

const ARTIFACT_LABELS: Record<ArtifactKind, string> = {
  common_indent: "Indent",
  continuation_indent: "Hard-wrap",
  quote_decor: "Quote",
  box_drawing: "Box Table",
  cc_marker: "Claude Code",
  trailing_whitespace: "Trailing Space",
  code_fence: "Code Fence",
  cjk_multiline: "CJK Wrap",
};

export function artifactLabel(kind: ArtifactKind): string {
  return ARTIFACT_LABELS[kind];
}
