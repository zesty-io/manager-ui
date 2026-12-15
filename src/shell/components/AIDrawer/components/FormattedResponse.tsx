import { Box } from "@mui/material";
import { useMemo } from "react";
import { AnimatedText } from "./AnimatedText";
import { CopyButton } from "./CopyButton";
import { classifyResponse } from "../utils/classifyResponse";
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
  const isFormatted = useMemo(
    () =>
      classifyResponse(value) === "html" &&
      hasVisibleContent(sanitizeHtml(value)),
    [value]
  );

  if (!isFormatted) {
    return (
      <Box sx={{ maxWidth: textMaxWidth ?? "unset" }}>
        <AnimatedText text={value} animate={animate} onGrow={onGrow} />
      </Box>
    );
  }

  return (
    <Box>
      <FormattedHtml html={value} />
      <CopyButton value={value} />
    </Box>
  );
};
