import {
  ContentItem,
  ContentModel,
  ContentNavItem,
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

// Each page model's position in the content nav, walked depth first by `sort`.
// A single-page model appears as its item's entry, a multi-page model as its
// own; blocks and datasets are not in the nav.
export const getContentNavModelOrder = (
  navItems: ContentNavItem[] | undefined
): Map<string, number> => {
  const order = new Map<string, number>();
  if (!navItems?.length) return order;
  // An entry whose parent is missing from the nav sits at the root, as in
  // the content nav.
  const present = new Set(navItems.map((item) => item.ZUID));
  const children = new Map<string, ContentNavItem[]>();
  navItems.forEach((item) => {
    const parent =
      item.parentZUID && present.has(item.parentZUID) ? item.parentZUID : "";
    const siblings = children.get(parent);
    if (siblings) {
      siblings.push(item);
    } else {
      children.set(parent, [item]);
    }
  });
  const visit = (parent: string, seen: Set<string>) => {
    if (seen.has(parent)) return;
    seen.add(parent);
    [...(children.get(parent) ?? [])]
      .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))
      .forEach((item) => {
        if (
          item.contentModelZUID &&
          (item.type === "item" || item.type === "pageset") &&
          !order.has(item.contentModelZUID)
        ) {
          order.set(item.contentModelZUID, order.size);
        }
        visit(item.ZUID, seen);
      });
  };
  visit("", new Set());
  return order;
};

// Pages in content nav order (any the nav does not list after them, by
// label), then blocks by label.
export const sortNavigableModels = (
  models: NavigableModel[],
  navOrder: Map<string, number>
): NavigableModel[] =>
  [...models].sort((a, b) => {
    const aBlock = a.type === "block";
    const bBlock = b.type === "block";
    if (aBlock !== bBlock) return aBlock ? 1 : -1;
    const aIndex = navOrder.get(a.ZUID) ?? Infinity;
    const bIndex = navOrder.get(b.ZUID) ?? Infinity;
    if (aIndex !== bIndex) return aIndex - bIndex;
    return a.label.localeCompare(b.label);
  });
