import { Box } from "@mui/material";
import { useMemo } from "react";
import { AnimatedText } from "./AnimatedText";
import { CopyButton } from "./CopyButton";
import { getRefRegistry } from "../../../../engine/refRegistry";
import { classifyResponse } from "../utils/classifyResponse";
import { FormattedCode } from "./FormattedCode";
import {
  escapeMentionedTags,
  escapeUnknownTags,
  isMarkdown,
  markdownToHtml,
} from "../utils/markdown";
import {
  FormattedHtml,
  hasVisibleContent,
  sanitizeHtml,
} from "./FormattedHtml";

type FormattedResponseProps = {
  value: string;
  refKey?: string;
  animate: boolean;
  onGrow?: () => void;
  // Width cap for the plain text path; formatted views are uncapped.
  textMaxWidth?: number;
};

// Null when there is nothing visible left to preview.
const toPreviewHtml = (value: string, isMarkdownValue: boolean) => {
  const converted = escapeUnknownTags(
    isMarkdownValue ? markdownToHtml(value) : escapeMentionedTags(value)
  );
  return hasVisibleContent(sanitizeHtml(converted)) ? converted : null;
};

type ProseSegmentProps = {
  value: string;
  textMaxWidth?: number;
};

// A fenced reply is Markdown, so its prose skips the HTML check: a tag named in
// inline code (`<div>`) would otherwise be rendered as an element.
const ProseSegment = ({ value, textMaxWidth }: ProseSegmentProps) => {
  const html = useMemo(
    () => (isMarkdown(value) ? toPreviewHtml(value, true) : null),
    [value]
  );

  return html === null ? (
    <Box sx={{ maxWidth: textMaxWidth ?? "unset" }}>
      <AnimatedText text={value} animate={false} />
    </Box>
  ) : (
    <FormattedHtml html={html} />
  );
};

export const FormattedResponse = ({
  value,
  refKey,
  animate,
  onGrow,
  textMaxWidth,
}: FormattedResponseProps) => {
  const classification = useMemo(() => {
    const fileName =
      refKey === "code-editor"
        ? getRefRegistry()?.["code-editor"]?.context?.()?.fileName
        : undefined;
    return classifyResponse(value, refKey, fileName);
  }, [value, refKey]);

  // HTML and Markdown share one preview; Markdown is converted first.
  const html = useMemo(() => {
    const { kind } = classification;
    if (kind !== "html" && kind !== "markdown") return null;

    return toPreviewHtml(value, kind === "markdown");
  }, [classification, value]);

  if (classification.kind === "code") {
    return (
      <Box>
        <FormattedCode
          code={classification.code}
          language={classification.language}
        />
        <CopyButton value={classification.code} />
      </Box>
    );
  }

  if (classification.kind === "mixed") {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        {classification.segments.map((segment, index) =>
          segment.type === "code" ? (
            <Box key={index}>
              <FormattedCode code={segment.code} language={segment.language} />
              <CopyButton value={segment.code} />
            </Box>
          ) : (
            <ProseSegment
              key={index}
              value={segment.value}
              textMaxWidth={textMaxWidth}
            />
          )
        )}
      </Box>
    );
  }

  if (html === null) {
    return (
      <Box sx={{ maxWidth: textMaxWidth ?? "unset" }}>
        <AnimatedText text={value} animate={animate} onGrow={onGrow} />
      </Box>
    );
  }

  return (
    <Box>
      <FormattedHtml html={html} />
      <CopyButton value={value} />
    </Box>
  );
};
