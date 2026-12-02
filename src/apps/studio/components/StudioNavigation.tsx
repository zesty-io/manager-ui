import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import FormatListBulletedRoundedIcon from "@mui/icons-material/FormatListBulletedRounded";
import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import {
  Autocomplete,
  Box,
  SvgIconProps,
  TextField,
  Typography,
  createFilterOptions,
} from "@mui/material";
import { Block } from "@zesty-io/material";
import {
  ComponentType,
  HTMLAttributes,
  ReactNode,
  RefObject,
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { List, ListImperativeAPI, RowComponentProps } from "react-window";
import {
  useGetContentModelItemsQuery,
  useGetContentModelsQuery,
  useGetContentNavItemsQuery,
  useGetLangsQuery,
  useLazyGetContentModelItemsQuery,
} from "shell/services/instance";
import { ContentItem } from "shell/services/types";
import { notify } from "shell/store/notifications";
import { AppState } from "shell/store/types";
import { findItemByPath } from "../utils/pathResolver";
import {
  NavigableModel,
  NavigableModelType,
  StudioNavigationTarget,
  getItemNavigationTarget,
  getModelNavigationTarget,
  getNavigationItemLabel,
  getContentNavModelOrder,
  getNavigationItems,
  isNavigableModel,
  sortNavigableModels,
} from "../utils/navigationItems";

// The schema app's `modelIconMap` icons.
const MODEL_TYPE_ICONS: Record<
  NavigableModelType,
  ComponentType<SvgIconProps>
> = {
  templateset: DescriptionRoundedIcon,
  pageset: FormatListBulletedRoundedIcon,
  block: Block,
};

const SELECT_WIDTH = 170;
const POPOVER_WIDTH = 280;

// Type-ahead matches a model's display label and its reference name.
const filterModels = createFilterOptions<NavigableModel>({
  stringify: (model) => `${model.label} ${model.name}`,
});

// Type-ahead matches an item's title or, for a page, its path.
const filterItems = (
  items: ContentItem[],
  { inputValue }: { inputValue: string }
): ContentItem[] => {
  const query = inputValue.trim().toLowerCase();
  if (!query) return items;
  return items.filter(
    (item) =>
      getNavigationItemLabel(item).toLowerCase().includes(query) ||
      !!item.web?.path?.toLowerCase().includes(query)
  );
};

// Title only (block variants), or title over path (pages).
const ITEM_ROW_HEIGHT = 36;
const PAGE_ROW_HEIGHT = 52;
const ITEM_VISIBLE_ROWS = 8;

type ItemRowProps = { options: ReactNode[] };

const ItemRow = ({
  index,
  style,
  options,
}: RowComponentProps<ItemRowProps>) => (
  <Box style={style}>{options[index]}</Box>
);

const ItemListContext = createContext<{
  listRef: RefObject<ListImperativeAPI> | null;
  rowHeight: number;
}>({ listRef: null, rowHeight: ITEM_ROW_HEIGHT });

// A multi-page model can hold thousands of items, so the item list renders
// only the rows in view.
const VirtualizedListbox = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLElement>
>(function VirtualizedListbox({ children, ...other }, ref) {
  const { listRef, rowHeight } = useContext(ItemListContext);
  const options = Array.isArray(children) ? children : [children];
  const height = Math.min(options.length, ITEM_VISIBLE_ROWS) * rowHeight;

  return (
    <div
      ref={ref}
      {...other}
      style={{ height, padding: 0, overflow: "hidden" }}
    >
      <List
        listRef={listRef ?? undefined}
        rowCount={options.length}
        rowHeight={rowHeight}
        overscanCount={5}
        rowProps={{ options }}
        rowComponent={ItemRow}
        style={{ height }}
      />
    </div>
  );
});

type StudioNavigationProps = {
  /** The model Studio is rendering: the page's, the block's, or the empty one. */
  currentModelZUID: string;
  /** The item Studio is rendering; empty when the model has none. */
  currentItemZUID: string;
  /** Language of the rendered page. Unset for a block or an empty model. */
  pageLangID?: number;
  /** Returns false when the switch did not happen at once (the unsaved edits
   *  prompt is open, or nothing changed). */
  onNavigate: (target: StudioNavigationTarget) => boolean;
};

export const StudioNavigation = ({
  currentModelZUID,
  currentItemZUID,
  pageLangID,
  onNavigate,
}: StudioNavigationProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { data: models, isLoading: isLoadingModels } =
    useGetContentModelsQuery();
  const { data: languages } = useGetLangsQuery({});
  const { data: navItems } = useGetContentNavItemsQuery();
  // The homepage's model, when its item is already in the content cache.
  const homeModelZUID = useSelector(
    (state: AppState) =>
      findItemByPath("/", state.content)?.meta?.contentModelZUID ?? ""
  );
  // Open, each select is a search box: it starts empty rather than showing
  // the selected name. A query is null until the user edits the field, so an
  // edit made while the list is still closed is shown as typed; it resets on
  // close.
  const [isTemplateOpen, setIsTemplateOpen] = useState(false);
  const [templateQuery, setTemplateQuery] = useState<string | null>(null);
  const [isItemOpen, setIsItemOpen] = useState(false);
  const [itemQuery, setItemQuery] = useState<string | null>(null);
  const [fetchModelItems] = useLazyGetContentModelItemsQuery();
  // The model picked while its items load, so the dropdown does not snap back.
  const [pendingModel, setPendingModel] = useState<NavigableModel | null>(null);
  const navigationRequestRef = useRef(0);
  const itemListRef = useRef<ListImperativeAPI>(null);
  // The item list only renders rows in view, and MUI can only highlight
  // rendered rows, so the keyboard highlight is scrolled to and styled here.
  const filteredItemsRef = useRef<ContentItem[]>([]);
  const [highlightedItemZUID, setHighlightedItemZUID] = useState("");

  const defaultLangID = useMemo(
    () => languages?.find((lang) => lang.default)?.ID ?? null,
    [languages]
  );
  const pageLanguage = pageLangID ?? defaultLangID;

  const modelOptions = useMemo(
    () =>
      sortNavigableModels(
        (models ?? []).filter(isNavigableModel),
        getContentNavModelOrder(navItems)
      ),
    [models, navItems]
  );

  const currentModel = useMemo(
    () => modelOptions.find((model) => model.ZUID === currentModelZUID) ?? null,
    [currentModelZUID, modelOptions]
  );

  // A navigation that lands, or a `?path=` load, settles any pending pick. An
  // empty model is a page still resolving (e.g. coming back from a block).
  useEffect(() => {
    if (!currentModelZUID) return;
    setPendingModel(null);
  }, [currentModelZUID, currentItemZUID]);

  const showItemSelect =
    currentModel?.type === "pageset" || currentModel?.type === "block";

  const { data: modelItems, isFetching: isFetchingItems } =
    useGetContentModelItemsQuery(
      { modelZUID: currentModelZUID },
      { skip: !showItemSelect }
    );

  const itemOptions = useMemo(
    () =>
      currentModel
        ? getNavigationItems(
            modelItems,
            currentModel.type,
            pageLanguage,
            defaultLangID
          )
        : [],
    [currentModel, defaultLangID, modelItems, pageLanguage]
  );

  const currentItem = useMemo(
    () =>
      itemOptions.find((item) => item.meta.ZUID === currentItemZUID) ?? null,
    [currentItemZUID, itemOptions]
  );

  const handleModelChange = async (model: NavigableModel | null) => {
    if (!model || model.ZUID === currentModelZUID) return;
    const requestId = ++navigationRequestRef.current;
    setPendingModel(model);
    try {
      const items = await fetchModelItems({ modelZUID: model.ZUID }).unwrap();
      // A later pick supersedes this one.
      if (requestId !== navigationRequestRef.current) return;
      const navigated = onNavigate(
        getModelNavigationTarget(
          model,
          getNavigationItems(items, model.type, pageLanguage, defaultLangID)
        )
      );
      // Kept until the new model renders; dropped while the unsaved edits
      // prompt holds the switch, so the dropdown matches the canvas.
      if (!navigated) setPendingModel(null);
    } catch {
      if (requestId !== navigationRequestRef.current) return;
      setPendingModel(null);
      dispatch(
        notify({
          kind: "warn",
          message: t("content.studioNavigationLoadFailed"),
        })
      );
    }
  };

  const handleItemChange = (item: ContentItem | null) => {
    if (!item || !currentModel || item.meta.ZUID === currentItemZUID) return;
    onNavigate(getItemNavigationTarget(currentModel, item));
  };

  const renderModelIcon = (model: NavigableModel) => {
    const Icon =
      model.ZUID === homeModelZUID
        ? HomeRoundedIcon
        : MODEL_TYPE_ICONS[model.type];
    return <Icon fontSize="small" sx={{ color: "text.secondary" }} />;
  };
  const searchIcon = (
    <SearchRoundedIcon fontSize="small" sx={{ color: "text.secondary" }} />
  );

  const selectedModel = pendingModel ?? currentModel;
  const showItemPaths = currentModel?.type === "pageset";
  const itemRowHeight = showItemPaths ? PAGE_ROW_HEIGHT : ITEM_ROW_HEIGHT;
  const itemSelectLabel =
    currentModel?.type === "block"
      ? t("content.studioNavigationVariantLabel")
      : t("content.studioNavigationItemLabel");

  return (
    <Box display="flex" alignItems="center" gap={1} minWidth={0}>
      <Autocomplete
        data-cy="StudioTemplateSelect"
        size="small"
        disableClearable
        autoHighlight
        loading={isLoadingModels}
        options={modelOptions}
        // MUI cannot type a controlled `disableClearable` value as nullable.
        value={selectedModel as NavigableModel}
        onChange={(_evt, model) => handleModelChange(model)}
        open={isTemplateOpen}
        onOpen={() => setIsTemplateOpen(true)}
        onClose={() => {
          setIsTemplateOpen(false);
          setTemplateQuery(null);
        }}
        inputValue={
          templateQuery ?? (isTemplateOpen ? "" : selectedModel?.label ?? "")
        }
        onInputChange={(_evt, value, reason) => {
          if (reason === "input") setTemplateQuery(value);
        }}
        isOptionEqualToValue={(option, value) => option.ZUID === value.ZUID}
        getOptionLabel={(model) => model.label}
        filterOptions={filterModels}
        slotProps={{
          popper: {
            placement: "bottom-start",
            style: { width: POPOVER_WIDTH },
          },
        }}
        renderOption={({ key, ...props }, model) => (
          <Box
            component="li"
            key={key}
            {...props}
            data-cy={`StudioTemplateOption-${model.ZUID}`}
            sx={{ gap: 1 }}
          >
            {renderModelIcon(model)}
            <Typography variant="body2" noWrap>
              {model.label}
            </Typography>
          </Box>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={
              isTemplateOpen
                ? t("content.studioNavigationSearchPages")
                : t("content.studioNavigationTemplateLabel")
            }
            inputProps={{
              ...params.inputProps,
              "aria-label": t("content.studioNavigationTemplateLabel"),
              "data-cy": "StudioTemplateSelectInput",
            }}
            InputProps={{
              ...params.InputProps,
              startAdornment: isTemplateOpen
                ? searchIcon
                : selectedModel
                ? renderModelIcon(selectedModel)
                : null,
            }}
          />
        )}
        sx={{ width: SELECT_WIDTH }}
      />
      {showItemSelect && !pendingModel ? (
        <ItemListContext.Provider
          value={{ listRef: itemListRef, rowHeight: itemRowHeight }}
        >
          <Autocomplete
            data-cy="StudioResourceSelect"
            size="small"
            disableClearable
            autoHighlight
            loading={isFetchingItems}
            disabled={!isFetchingItems && !itemOptions.length}
            options={itemOptions}
            value={currentItem as ContentItem}
            onChange={(_evt, item) => handleItemChange(item)}
            open={isItemOpen}
            onOpen={() => setIsItemOpen(true)}
            onClose={() => {
              setIsItemOpen(false);
              setItemQuery(null);
            }}
            inputValue={
              itemQuery ??
              (isItemOpen || !currentItem
                ? ""
                : getNavigationItemLabel(currentItem))
            }
            onInputChange={(_evt, value, reason) => {
              if (reason === "input") setItemQuery(value);
            }}
            isOptionEqualToValue={(option, value) =>
              option.meta.ZUID === value.meta.ZUID
            }
            getOptionLabel={getNavigationItemLabel}
            filterOptions={(options, state) => {
              const filtered = filterItems(options, state);
              filteredItemsRef.current = filtered;
              return filtered;
            }}
            onHighlightChange={(_evt, item, reason) => {
              setHighlightedItemZUID(item?.meta.ZUID ?? "");
              if (!item || reason !== "keyboard") return;
              const index = filteredItemsRef.current.indexOf(item);
              if (index >= 0) {
                itemListRef.current?.scrollToRow({ index, align: "auto" });
              }
            }}
            renderOption={({ key, className, ...props }, item) => (
              <Box
                component="li"
                key={key}
                {...props}
                className={
                  item.meta.ZUID === highlightedItemZUID
                    ? `${className} Mui-focused`
                    : className
                }
                data-cy={`StudioResourceOption-${item.meta.ZUID}`}
                sx={{ height: itemRowHeight }}
              >
                <Box display="flex" flexDirection="column" minWidth={0}>
                  <Typography variant="body2" noWrap>
                    {getNavigationItemLabel(item)}
                  </Typography>
                  {showItemPaths && item.web?.path ? (
                    <Typography
                      variant="body3"
                      color="text.secondary"
                      noWrap
                      data-cy={`StudioResourceOptionPath-${item.meta.ZUID}`}
                    >
                      {item.web.path}
                    </Typography>
                  ) : null}
                </Box>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder={
                  isItemOpen
                    ? t("content.studioNavigationSearch")
                    : itemSelectLabel
                }
                inputProps={{
                  ...params.inputProps,
                  "aria-label": itemSelectLabel,
                  "data-cy": "StudioResourceSelectInput",
                }}
                InputProps={{
                  ...params.InputProps,
                  startAdornment: isItemOpen ? searchIcon : null,
                }}
              />
            )}
            slotProps={{
              listbox: { component: VirtualizedListbox },
              popper: {
                placement: "bottom-start",
                style: { width: POPOVER_WIDTH },
              },
            }}
            sx={{ width: SELECT_WIDTH }}
          />
        </ItemListContext.Provider>
      ) : null}
    </Box>
  );
};
