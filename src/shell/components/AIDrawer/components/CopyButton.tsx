import { Button } from "@mui/material";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type CopyButtonProps = {
  value: string;
};

export const CopyButton = ({ value }: CopyButtonProps) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Button
      data-cy="AIDrawerCopyButton"
      variant="outlined"
      color="primary"
      size="small"
      onClick={handleCopy}
      startIcon={copied ? <CheckRoundedIcon /> : <ContentCopyRoundedIcon />}
      sx={{ mt: 1.25 }}
    >
      {copied ? t("common.copied") : t("common.copy")}
    </Button>
  );
};
