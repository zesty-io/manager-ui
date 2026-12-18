import { resolveMonacoLang } from "../../../../apps/code-editor/src/store/files";
import { isMarkdown, isUnknownElement } from "./markdown";

export type Classification =
  | { kind: "html" | "markdown" | "text" }
  // `code` is the text to show and copy (fence stripped); language is a Monaco id.
  | { kind: "code"; language: string; code: string }
  // Prose around one or more fenced blocks; text segments are classified on their own.
  | { kind: "mixed"; segments: Segment[] };

export type Segment =
  | { type: "text"; value: string }
  | { type: "code"; language: string; code: string };

// Languages bundled in webpack.config.js; anything else renders as plaintext.
const SUPPORTED_LANGUAGES = [
  "html",
  "css",
  "less",
  "scss",
  "javascript",
  "typescript",
  "json",
  "xml",
  "markdown",
];

const FENCE_ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  htm: "html",
  sass: "scss",
  md: "markdown",
  jsonc: "json",
  rss: "xml",
};

// Known HTML elements only, so prose and placeholders like `<api_key>` stay text.
const hasHTMLElements = (value: string) => {
  const doc = new DOMParser().parseFromString(value, "text/html");
  return [
    ...doc.body.querySelectorAll("*"),
    ...doc.head.querySelectorAll("*"),
  ].some((element) => !isUnknownElement(element));
};

// Block syntax HTML never uses: ATX headings, list items, blockquotes.
const MARKDOWN_BLOCK = /^(#{1,6}[ \t]|[ \t]*([-*+]|\d+\.)[ \t]+\S|>[ \t]?\S)/m;

// Prose-led text with Markdown block syntax; tags inside it are inline HTML.
const isMarkdownWithTags = (value: string) =>
  !value.trimStart().startsWith("<") && MARKDOWN_BLOCK.test(value);

const PLAINTEXT = "plaintext";
const CODE_EDITOR_REF_KEY = "code-editor";
const FENCE = /^```([^\n`]*)\n([\s\S]*?)\n?^```[ \t]*$/gm;

const fenceLanguage = (tag: string) => {
  const language = FENCE_ALIASES[tag] ?? tag;
  return SUPPORTED_LANGUAGES.includes(language) ? language : PLAINTEXT;
};

// The open code app file's language, or null when it has none we support.
// resolveMonacoLang returns "parsley" for unknown extensions, so check the list.
const languageFromFile = (fileName?: string) => {
  const language = fileName ? resolveMonacoLang(fileName) : "";
  return SUPPORTED_LANGUAGES.includes(language) ? language : null;
};

// Cuts the response into prose and fenced code, in order. An untagged fence
// uses `untaggedLanguage`.
const splitFences = (value: string, untaggedLanguage: string): Segment[] => {
  const segments: Segment[] = [];
  let end = 0;

  const addText = (text: string) => {
    if (text.trim()) segments.push({ type: "text", value: text.trim() });
  };

  for (const match of value.matchAll(FENCE)) {
    const start = match.index ?? 0;
    const tag = match[1].trim().toLowerCase();

    addText(value.slice(end, start));
    segments.push({
      type: "code",
      language: tag ? fenceLanguage(tag) : untaggedLanguage,
      code: match[2],
    });
    end = start + match[0].length;
  }
  addText(value.slice(end));

  return segments;
};

export const classifyResponse = (
  value: string,
  refKey?: string,
  fileName?: string
): Classification => {
  if (typeof value !== "string" || !value.trim()) return { kind: "text" };

  const isCodeEditor = refKey === CODE_EDITOR_REF_KEY;
  const fileLanguage = isCodeEditor ? languageFromFile(fileName) : null;

  // 1. Fenced blocks are explicit, so they win over the HTML check:
  //    fenced HTML is code to copy, not a preview.
  const segments = splitFences(value, fileLanguage ?? PLAINTEXT);

  if (segments.some((segment) => segment.type === "code")) {
    const [first] = segments;

    return segments.length === 1 && first.type === "code"
      ? { kind: "code", language: first.language, code: first.code }
      : { kind: "mixed", segments };
  }

  // 2. HTML and Markdown preview wherever they appear.
  if (hasHTMLElements(value)) {
    return isMarkdownWithTags(value) && isMarkdown(value)
      ? { kind: "markdown" }
      : { kind: "html" };
  }

  // A language from the open file means the reply is code, not Markdown
  // (a JS comment or a CSS `#` line can look like Markdown). A .md file can
  // still preview as Markdown.
  const isCodeFile = !!fileLanguage && fileLanguage !== "markdown";

  if (!isCodeFile && isMarkdown(value)) return { kind: "markdown" };

  // 3. Whatever is left: code for the code-editor ref, otherwise prose.
  return isCodeEditor
    ? { kind: "code", language: fileLanguage ?? PLAINTEXT, code: value }
    : { kind: "text" };
};
