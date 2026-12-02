import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import FormatListBulletedRoundedIcon from "@mui/icons-material/FormatListBulletedRounded";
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
import { useDispatch } from "react-redux";
import { List, ListImperativeAPI, RowComponentProps } from "react-window";
import {
  useGetContentModelItemsQuery,
  useGetContentModelsQuery,
  useGetLangsQuery,
  useLazyGetContentModelItemsQuery,
} from "shell/services/instance";
import { ContentItem } from "shell/services/types";
import { notify } from "shell/store/notifications";
import {
  NAVIGABLE_MODEL_TYPES,
  NavigableModel,
  NavigableModelType,
  StudioNavigationTarget,
  getItemNavigationTarget,
  getModelNavigationTarget,
  getNavigationItemLabel,
  getNavigationItems,
  isNavigableModel,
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

const MODEL_TYPE_GROUP_KEYS: Record<NavigableModelType, string> = {
  templateset: "content.studioNavigationGroupSinglePage",
  pageset: "content.studioNavigationGroupMultiPage",
  block: "content.studioNavigationGroupBlock",
};

// Type-ahead matches a model's display label and its reference name.
const filterModels = createFilterOptions<NavigableModel>({
  stringify: (model) => `${model.label} ${model.name}`,
});

const filterItems = createFilterOptions<ContentItem>({
  stringify: getNavigationItemLabel,
});

const ITEM_ROW_HEIGHT = 36;
const ITEM_VISIBLE_ROWS = 8;

type ItemRowProps = { options: ReactNode[] };

const ItemRow = ({
  index,
  style,
  options,
}: RowComponentProps<ItemRowProps>) => (
  <Box style={style}>{options[index]}</Box>
);

const ItemListRefContext = createContext<RefObject<ListImperativeAPI> | null>(
  null
);

// A multi-page model can hold thousands of items, so the item list renders
// only the rows in view.
const VirtualizedListbox = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLElement>
>(function VirtualizedListbox({ children, ...other }, ref) {
  const listRef = useContext(ItemListRefContext);
  const options = Array.isArray(children) ? children : [children];
  const height = Math.min(options.length, ITEM_VISIBLE_ROWS) * ITEM_ROW_HEIGHT;

  return (
    <div
      ref={ref}
      {...other}
      style={{ height, padding: 0, overflow: "hidden" }}
    >
      <List
        listRef={listRef ?? undefined}
        rowCount={options.length}
        rowHeight={ITEM_ROW_HEIGHT}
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
      (models ?? [])
        .filter(isNavigableModel)
        .sort(
          (a, b) =>
            NAVIGABLE_MODEL_TYPES.indexOf(a.type) -
              NAVIGABLE_MODEL_TYPES.indexOf(b.type) ||
            a.label.localeCompare(b.label)
        ),
    [models]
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

  const renderModelIcon = (type: NavigableModelType) => {
    const Icon = MODEL_TYPE_ICONS[type];
    return <Icon fontSize="small" sx={{ color: "text.secondary" }} />;
  };

  const selectedModel = pendingModel ?? currentModel;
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
        isOptionEqualToValue={(option, value) => option.ZUID === value.ZUID}
        getOptionLabel={(model) => model.label}
        groupBy={(model) => t(MODEL_TYPE_GROUP_KEYS[model.type])}
        filterOptions={filterModels}
        renderOption={({ key, ...props }, model) => (
          <Box
            component="li"
            key={key}
            {...props}
            data-cy={`StudioTemplateOption-${model.ZUID}`}
            sx={{ gap: 1 }}
          >
            {renderModelIcon(model.type)}
            <Typography variant="body2" noWrap>
              {model.label}
            </Typography>
          </Box>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={t("content.studioNavigationTemplateLabel")}
            inputProps={{
              ...params.inputProps,
              "aria-label": t("content.studioNavigationTemplateLabel"),
              "data-cy": "StudioTemplateSelectInput",
            }}
            InputProps={{
              ...params.InputProps,
              startAdornment: selectedModel
                ? renderModelIcon(selectedModel.type)
                : null,
            }}
          />
        )}
        sx={{ width: 240 }}
      />
      {showItemSelect && !pendingModel ? (
        <ItemListRefContext.Provider value={itemListRef}>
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
                sx={{ height: ITEM_ROW_HEIGHT }}
              >
                <Typography variant="body2" noWrap>
                  {getNavigationItemLabel(item)}
                </Typography>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder={itemSelectLabel}
                inputProps={{
                  ...params.inputProps,
                  "aria-label": itemSelectLabel,
                  "data-cy": "StudioResourceSelectInput",
                }}
              />
            )}
            slotProps={{ listbox: { component: VirtualizedListbox } }}
            sx={{ width: 220 }}
          />
        </ItemListRefContext.Provider>
      ) : null}
    </Box>
  );
};
