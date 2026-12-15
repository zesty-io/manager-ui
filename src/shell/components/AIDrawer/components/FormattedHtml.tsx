import { Box } from "@mui/material";
import DOMPurify from "dompurify";
import { MouseEvent, useMemo } from "react";

type FormattedHtmlProps = {
  html: string;
};

// Model output, so it is always sanitized before it reaches the DOM.
export const sanitizeHtml = (html: string) =>
  DOMPurify.sanitize(html, {
    FORBID_TAGS: ["style"],
    FORBID_ATTR: ["style"],
  });

// False when sanitizing leaves nothing to show (e.g. a lone <script>).
export const hasVisibleContent = (sanitized: string) => {
  const doc = new DOMParser().parseFromString(sanitized, "text/html");
  return (
    !!doc.body.textContent?.trim() ||
    !!doc.body.querySelector("img,video,audio,svg,table,hr")
  );
};

export const FormattedHtml = ({ html }: FormattedHtmlProps) => {
  const sanitized = useMemo(() => sanitizeHtml(html), [html]);

  // Keep links from navigating the manager away.
  const handleClick = (e: MouseEvent<HTMLElement>) => {
    const anchor = (e.target as HTMLElement).closest("a");
    if (!anchor) return;
    e.preventDefault();
    const href = anchor.getAttribute("href");
    if (href) window.open(href, "_blank", "noopener,noreferrer");
  };

  return (
    <Box
      data-cy="AIDrawerFormattedHtml"
      onClick={handleClick}
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        p: 1.5,
        // Grows with the content; only wide content scrolls, within the drawer.
        maxWidth: "100%",
        overflowX: "auto",
        typography: "body2",
        overflowWrap: "break-word",
      }}
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};
