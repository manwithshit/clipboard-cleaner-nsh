export type ArtifactKind =
  | "common_indent"
  | "continuation_indent"
  | "quote_decor"
  | "box_drawing"
  | "cc_marker"
  | "trailing_whitespace"
  | "code_fence"
  | "cjk_multiline";

export interface CleanOptions {
  /**
   * Transform inline Markdown markers (`code`, **bold**, *italic*, [a](url), ## heading)
   * into IM-friendly Unicode punctuation (`「code」`, `【bold】`, etc.).
   * Defaults to `true` for 100% parity with Python `clipboard-cleaner`.
   */
  imInline?: boolean;
}

export interface ClipboardEntry {
  id: string;
  raw: string;
  cleaned: string;
  rawHash: string;
  cleanedHash: string;
  createdAt: number;
  artifacts: ArtifactKind[];
  source: "auto" | "manual";
}

export type InspectorTab = "clean" | "diff" | "raw";

export interface CleanerSettings {
  autoMonitor: boolean;
  imInlineMode: boolean;
  keepInTrayOnClose: boolean;
}

export const DEFAULT_SETTINGS: CleanerSettings = {
  autoMonitor: true,
  imInlineMode: true,
  keepInTrayOnClose: true,
};
