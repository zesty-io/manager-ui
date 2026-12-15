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
