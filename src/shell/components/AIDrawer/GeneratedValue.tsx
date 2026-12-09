import { Box, Typography } from "@mui/material";
import { ReactNode } from "react";
import { AnimatedText } from "./AnimatedText";
import { GeneratedImage } from "./GeneratedImage";

type GeneratedValueProps = {
  refKey?: string;
  value: string;
  animate: boolean;
  onGrow: () => void;
  // Host-specific content under the value, such as an Apply button.
  footer?: ReactNode;
};

export const GeneratedValue = ({
  refKey,
  value,
  animate,
  onGrow,
  footer,
}: GeneratedValueProps) => {
  const isImage = value?.startsWith("3-");

  return (
    <Box>
      <Box sx={{ maxWidth: isImage ? "unset" : 160 }}>
        {refKey && (
          <Typography
            variant="body3"
            fontWeight={600}
            color="text.disabled"
            sx={{
              mb: 1.25,
            }}
          >
            {refKey}
          </Typography>
        )}
        {isImage ? (
          <GeneratedImage src={value} />
        ) : (
          <AnimatedText text={value} animate={animate} onGrow={onGrow} />
        )}
      </Box>
      {footer}
    </Box>
  );
};
