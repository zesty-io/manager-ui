import {
  ContentItem,
  ContentModel,
  ModelType,
} from "../../../shell/services/types";

// Model types Studio can render, in the order the template dropdown groups
// them. A headless `dataset` has no page to show.
export const NAVIGABLE_MODEL_TYPES = [
  "templateset",
  "pageset",
  "block",
] as const;

export type NavigableModelType = (typeof NAVIGABLE_MODEL_TYPES)[number];

export type NavigableModel = ContentModel & { type: NavigableModelType };

export const isNavigableModel = (
  model: ContentModel
): model is NavigableModel =>
  (NAVIGABLE_MODEL_TYPES as readonly ModelType[]).includes(model.type);

// Where the template / item dropdowns send Studio. Pages go through the
// existing `?path=` flow; a block variant has no path and gets its own params;
// a model with nothing to render keeps only the model.
export type StudioNavigationTarget =
  | { kind: "path"; path: string }
  | { kind: "block"; modelZUID: string; itemZUID: string }
  | { kind: "empty"; modelZUID: string };

export const getNavigationItemLabel = (item: ContentItem): string =>
  item.web?.metaTitle?.trim() || item.meta?.ZUID || "";

// Last saved first, the content list's default order (`lastSaved`, desc):
// `web.createdAt` is when the item's current version was saved. Items with
// no date go last; ties keep the API's order.
const savedAt = (item: ContentItem): number | null => {
  const time = item.web?.createdAt ? Date.parse(item.web.createdAt) : NaN;
  return Number.isNaN(time) ? null : time;
};

const sortByLastSaved = (items: ContentItem[]): ContentItem[] =>
  [...items].sort((a, b) => {
    const aSaved = savedAt(a);
    const bSaved = savedAt(b);
    if (aSaved === bSaved) return 0;
    if (aSaved === null) return 1;
    if (bSaved === null) return -1;
    return bSaved - aSaved;
  });

/**
 * The items a model's dropdown offers, in the order its first one is chosen.
 *
 * Pages keep the items that have a path in `langID`, the language Studio is
 * showing, falling back to the default language when the model has none in
 * `langID`; a single-page model then falls back to its item in any language.
 * Block variants keep the default language.
 */
export const getNavigationItems = (
  items: ContentItem[] | undefined,
  modelType: NavigableModelType,
  langID: number | null,
  defaultLangID: number | null
): ContentItem[] => {
  if (!items?.length) return [];
  const inLanguage = (id: number | null) => (item: ContentItem) =>
    id === null || item.meta?.langID === id;

  if (modelType === "block") {
    return sortByLastSaved(items.filter(inLanguage(defaultLangID)));
  }

  const withPath = items.filter((item) => !!item.web?.path);
  let matching = withPath.filter(inLanguage(langID));
  if (!matching.length && langID !== defaultLangID) {
    matching = withPath.filter(inLanguage(defaultLangID));
  }
  if (modelType === "templateset" && !matching.length) {
    return sortByLastSaved(withPath);
  }
  return sortByLastSaved(matching);
};

export const getItemNavigationTarget = (
  model: Pick<ContentModel, "ZUID" | "type">,
  item: ContentItem
): StudioNavigationTarget => {
  if (model.type === "block") {
    return { kind: "block", modelZUID: model.ZUID, itemZUID: item.meta.ZUID };
  }
  return { kind: "path", path: item.web.path };
};

export const getModelNavigationTarget = (
  model: Pick<ContentModel, "ZUID" | "type">,
  navigationItems: ContentItem[]
): StudioNavigationTarget => {
  const [first] = navigationItems;
  if (!first) return { kind: "empty", modelZUID: model.ZUID };
  return getItemNavigationTarget(model, first);
};
