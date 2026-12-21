import showdown from "showdown";
import { CONVERTER_OPTIONS } from "shell/components/FieldTypeEditor/Converter";

// Mid-word underscores stay literal so snake_case names aren't emphasized.
const converter = new showdown.Converter({
  ...CONVERTER_OPTIONS,
  literalMidWordUnderscores: true,
});

const STRUCTURAL =
  "h1,h2,h3,h4,h5,h6,ul,ol,a,code,pre,em,strong,del,blockquote,table";

export const markdownToHtml = (value: string) => converter.makeHtml(value);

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
