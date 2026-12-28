import { Box } from "@mui/material";
import { SxProps, Theme } from "@mui/material/styles";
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

// Applies the MUI theme to the HTML returned by the MCP. It is injected as plain
// tags, not MUI components, so the theme has to be mapped onto each tag here.
// Values are theme references, so theme changes carry over without edits here.
const contentSx: SxProps<Theme> = {
  typography: "body2",
  color: "text.primary",

  "& h1": { typography: "h1" },
  "& h2": { typography: "h2" },
  "& h3": { typography: "h3" },
  "& h4": { typography: "h4" },
  "& h5": { typography: "h5" },
  "& h6": { typography: "h6" },
  "& :is(h1, h2, h3, h4, h5, h6)": { fontWeight: 700, m: 0, mb: 1 },
  "& * + :is(h1, h2, h3, h4, h5, h6)": { mt: 2 },

  "& :is(p, ul, ol, dl, blockquote, pre, table, figure)": { m: 0, mb: 1.5 },
  "& :is(ul, ol)": { pl: 3 },
  "& li + li": { mt: 0.5 },
  "& dd": { m: 0, pl: 2 },
  "& :is(b, strong, th, dt)": { fontWeight: 700 },
  "& :is(small, figcaption, caption)": { typography: "body3" },
  "& figcaption": { display: "block", mt: 0.5, color: "text.secondary" },
  "& caption": { display: "table-caption", color: "text.secondary" },

  "& a": {
    color: "info.dark",
    textDecoration: "none",
    "&:hover": { textDecoration: "underline" },
  },
  "& blockquote": {
    pl: 1.5,
    borderLeft: 4,
    borderColor: "divider",
    color: "text.secondary",
  },
  "& hr": {
    my: 2,
    border: 0,
    borderTop: 1,
    borderColor: "divider",
  },

  "& :is(code, kbd, samp, pre)": {
    typography: "body3",
    fontFamily: "monospace",
    bgcolor: "grey.100",
    borderRadius: 0.5,
  },
  "& :is(code, kbd, samp)": { display: "inline", px: 0.5 },
  "& pre": { display: "block", p: 1.5, borderRadius: 1, overflowX: "auto" },
  "& pre code": { p: 0, bgcolor: "transparent" },

  "& table": { borderCollapse: "collapse", typography: "body2" },
  "& :is(th, td)": {
    px: 1.5,
    py: 1,
    border: 1,
    borderColor: "divider",
    textAlign: "left",
    verticalAlign: "top",
  },
  "& th": { bgcolor: "grey.50" },
  "& :is(img, video, svg)": { maxWidth: "100%", height: "auto" },

  // No trailing gap after the last element.
  "& > :last-child, & :is(li, dd, blockquote, th, td, figure) > :last-child": {
    mb: 0,
  },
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
        ...contentSx,
        // Grows with the content; only wide content scrolls, within the drawer.
        maxWidth: "100%",
        overflowX: "auto",
        overflowWrap: "break-word",
      }}
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};
