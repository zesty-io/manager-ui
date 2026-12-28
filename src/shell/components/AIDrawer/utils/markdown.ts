import showdown from "showdown";
import { CONVERTER_OPTIONS } from "shell/components/FieldTypeEditor/Converter";

// Mid-word underscores stay literal so snake_case names aren't emphasized.
const converter = new showdown.Converter({
  ...CONVERTER_OPTIONS,
  literalMidWordUnderscores: true,
});

const STRUCTURAL =
  "h1,h2,h3,h4,h5,h6,ul,ol,a,code,pre,em,strong,del,blockquote,table";

// Inline code (skipped), or a tag as: slash, name, attributes.
const CODE_OR_TAG =
  /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|<(\/?)([a-z][\w-]*)(\s[^<>]*?)?\/?>/gi;
const VOID_TAGS = ["br", "hr", "img", "input", "wbr"];

// Prose names tags without closing them ("the <strong> tag"); escape those so
// they show as text. Tags with attributes or a closing tag are real HTML.
export const escapeMentionedTags = (value: string) => {
  if (value.trimStart().startsWith("<")) return value;

  const mentions = new Set<number>();
  const open: Record<string, { index: number; isBare: boolean }[]> = {};

  for (const match of value.matchAll(CODE_OR_TAG)) {
    const [, codeTicks, slash, tag, attributes] = match;
    if (codeTicks) continue;

    const index = match.index ?? 0;
    const name = tag.toLowerCase();
    const isBare = !attributes?.trim();

    if (VOID_TAGS.includes(name)) {
      // Attached to a word (`one<br>two`), it is a real line break.
      if (isBare && /\s/.test(value[index - 1])) mentions.add(index);
    } else if (!slash) {
      (open[name] ??= []).push({ index, isBare });
    } else if (!open[name]?.pop()) {
      mentions.add(index);
    }
  }

  Object.values(open)
    .flat()
    .forEach(({ index, isBare }) => isBare && mentions.add(index));

  return value.replace(CODE_OR_TAG, (match, ...args) =>
    mentions.has(args[args.length - 2])
      ? match.replace("<", "&lt;").replace(">", "&gt;")
      : match
  );
};

export const markdownToHtml = (value: string) =>
  converter.makeHtml(escapeMentionedTags(value));

// Showdown converts any string, so only treat it as Markdown when the output has structure.
export const isMarkdown = (value: string) => {
  const doc = new DOMParser().parseFromString(
    markdownToHtml(value),
    "text/html"
  );
  return !!doc.body.querySelector(STRUCTURAL);
};

// Hyphenated names like `<api-key>` parse as valid custom elements, not HTMLUnknownElement.
export const isUnknownElement = (element: Element) =>
  element instanceof HTMLUnknownElement || element.localName.includes("-");

// Shows unknown tags like `<api_key>` as literal text, since the sanitizer would drop them.
// The parser nests what follows an unclosed tag inside it, so children are kept in place.
export const escapeUnknownTags = (html: string) => {
  const doc = new DOMParser().parseFromString(html, "text/html");

  const lowered = html.toLowerCase();
  const seen: Record<string, number> = {};

  doc.body.querySelectorAll("*").forEach((element) => {
    if (!isUnknownElement(element)) return;

    const { localName } = element;
    const closing = `</${localName}>`;
    // Per tag name, only the first N occurrences (N = closing tags in source) were closed.
    const index = (seen[localName] = (seen[localName] ?? -1) + 1);
    const wasClosed = index < lowered.split(closing).length - 1;

    element.replaceWith(
      doc.createTextNode(`<${localName}>`),
      ...element.childNodes,
      ...(wasClosed ? [doc.createTextNode(closing)] : [])
    );
  });

  return doc.body.innerHTML;
};
