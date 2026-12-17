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

// Shows unknown tags like `<api_key>` as literal text, since the sanitizer would drop them.
// The parser nests what follows an unclosed tag inside it, so children are kept in place.
export const escapeUnknownTags = (html: string) => {
  const doc = new DOMParser().parseFromString(html, "text/html");

  doc.body.querySelectorAll("*").forEach((element) => {
    if (!(element instanceof HTMLUnknownElement)) return;

    element.replaceWith(
      doc.createTextNode(`<${element.localName}>`),
      ...element.childNodes
    );
  });

  return doc.body.innerHTML;
};
