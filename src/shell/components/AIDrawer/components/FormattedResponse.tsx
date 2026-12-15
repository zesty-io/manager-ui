import { Box } from "@mui/material";
import { useMemo } from "react";
import { AnimatedText } from "./AnimatedText";
import { CopyButton } from "./CopyButton";
import { classifyResponse } from "../utils/classifyResponse";
import { markdownToHtml } from "../utils/markdown";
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

export const FormattedResponse = ({
  value,
  animate,
  onGrow,
  textMaxWidth,
}: FormattedResponseProps) => {
  // HTML and Markdown share one preview; Markdown is converted first.
  const html = useMemo(() => {
    const kind = classifyResponse(value);

    if (kind === "text") return null;

    const converted = kind === "markdown" ? markdownToHtml(value) : value;

    return hasVisibleContent(sanitizeHtml(converted)) ? converted : null;
  }, [value]);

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
