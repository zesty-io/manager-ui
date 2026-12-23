import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { FetchBaseQueryError } from "@reduxjs/toolkit/query";
import { useRenderParsleyPreviewMutation } from "shell/services/mcp";

// The load balancer in front of PVL answers 413 at 1 MiB. The margin covers
// the multipart framing and the zuid field.
const PVL_MAX_PARSLEY_BYTES = 1024 * 1024 - 1024;
// A healthy render takes well under a second; {{this.autolayout()}} never
// answers at all.
const PVL_TIMEOUT_MS = 20000;

const loadsExternalStylesheet = (source: string) =>
  (source.match(/<link\b[^>]*>/gi) || []).some(
    (tag) =>
      /stylesheet/i.test(tag) && /\bhref\s*=\s*["']?(?:https?:)?\/\//i.test(tag)
  );

// The rendered markup, or why there is none.
export type StudioPvlRender = { html: string } | { error: string };

type Args = {
  randomHashID?: string;
  // The content item the Parsley renders as `this`.
  pageItemZUID: string;
};

// Renders Parsley as the page's item through WebEngine's PVL endpoint, as the
// canvas would show it. Shared by the AI's whole-view preview and a dropped
// block's preview.
export const useStudioPvlRender = ({ randomHashID, pageItemZUID }: Args) => {
  const { t } = useTranslation();
  const [renderParsleyPreview] = useRenderParsleyPreviewMutation();

  // Why `parsley` cannot be sent at all, or null when it can.
  const checkParsley = useCallback(
    (parsley: string): string | null => {
      // Multipart encoding sends every line ending as CRLF.
      const bytes = new TextEncoder().encode(
        parsley.replace(/\r\n|\r|\n/g, "\r\n")
      ).length;
      if (bytes > PVL_MAX_PARSLEY_BYTES) {
        return t("content.studioAiPreviewTooLarge");
      }
      // Without the instance's hash the request would go to the bare preview
      // domain, carrying the user's token.
      if (!randomHashID) return t("content.studioAiPreviewNoInstance");
      return null;
    },
    [randomHashID, t]
  );

  const describeError = useCallback(
    (error: unknown, source: string) => {
      const status = (error as FetchBaseQueryError)?.status;
      const seconds = PVL_TIMEOUT_MS / 1000;
      if (status === "TIMEOUT_ERROR") {
        return source.includes("autolayout(")
          ? t("content.studioAiPreviewTimeoutAutolayout", {
              seconds,
              call: "{{this.autolayout()}}",
            })
          : t("content.studioAiPreviewTimeout", { seconds });
      }
      // Only a 200 carries CORS headers, so every error PVL answers (a Parsley
      // 400, the edge's content-filter 403, the load balancer's 413) reaches
      // the browser as a failed fetch with no status to read.
      const failed = t("content.studioAiPreviewRejected");
      return loadsExternalStylesheet(source)
        ? `${failed} ${t("content.studioAiPreviewStylesheet")}`
        : failed;
    },
    [t]
  );

  const renderParsley = useCallback(
    async (parsley: string): Promise<StudioPvlRender> => {
      const blocked = checkParsley(parsley);
      if (blocked) return { error: blocked };
      try {
        const html = await renderParsleyPreview({
          // Always https: the dev config's http:// preview host redirects, and
          // a preflighted request cannot follow a redirect.
          origin: `https://${randomHashID}${CONFIG.URL_PREVIEW}`,
          parsley,
          itemZUID: pageItemZUID,
          timeout: PVL_TIMEOUT_MS,
        }).unwrap();
        return { html };
      } catch (error) {
        return { error: describeError(error, parsley) };
      }
    },
    [
      checkParsley,
      describeError,
      pageItemZUID,
      randomHashID,
      renderParsleyPreview,
    ]
  );

  return { checkParsley, renderParsley };
};
