const CONTENT_APP_PATTERN = /^\/content\/[^/]+\/[^/]+$/;
const CONTENT_META_PATTERN = /^\/content\/[^/]+\/[^/]+\/meta$/;
const BLOCKS_PATTERN = /^\/blocks\/[^/]+\/[^/]+\/?$/;
const CODE_APP_PATTERN = /^\/code\/file\/.+/;
const STUDIO_PATTERN = /^\/studio(\/|$)/;

export const isContentAppPath = (pathname: string) =>
  CONTENT_APP_PATTERN.test(pathname);

export const isContentMetaPath = (pathname: string) =>
  CONTENT_META_PATTERN.test(pathname);

export const isBlocksPath = (pathname: string) => BLOCKS_PATTERN.test(pathname);

export const isCodeAppPath = (pathname: string) =>
  CODE_APP_PATTERN.test(pathname);

// Single source of truth for where the AI drawer is available, shared between
// GlobalTopbar (toggle visibility) and AIDrawer (render gating). Studio has
// its own AI panel, so the global drawer stays off there.
export const isAIDrawerSupportedPath = (pathname: string): boolean =>
  !STUDIO_PATTERN.test(pathname);
