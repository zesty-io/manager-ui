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
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import { List, RowComponentProps } from "react-window";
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

// Same icons the schema app's `modelIconMap` uses. Studio does not import
// from the schema app, so it keeps its own copy of the three it lists.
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

// A multi-page model can hold thousands of items, so the item list renders
// only the rows in view.
const VirtualizedListbox = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLElement>
>(function VirtualizedListbox({ children, ...other }, ref) {
  const options = Array.isArray(children) ? children : [children];
  const height = Math.min(options.length, ITEM_VISIBLE_ROWS) * ITEM_ROW_HEIGHT;

  return (
    <div
      ref={ref}
      {...other}
      style={{ height, padding: 0, overflow: "hidden" }}
    >
      <List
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
  onNavigate: (target: StudioNavigationTarget) => void;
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

  // A navigation that lands, or a `?path=` load, settles any pending pick.
  useEffect(() => {
    setPendingModel(null);
  }, [currentModelZUID]);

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
            currentModel.type === "block" ? defaultLangID : pageLanguage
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
      const language = model.type === "block" ? defaultLangID : pageLanguage;
      onNavigate(
        getModelNavigationTarget(
          model,
          getNavigationItems(items, model.type, language)
        )
      );
    } catch {
      if (requestId !== navigationRequestRef.current) return;
      dispatch(
        notify({
          kind: "warn",
          message: t("content.studioNavigationLoadFailed"),
        })
      );
    } finally {
      // Clear the pick once the navigation is handed over. If the unsaved
      // edits prompt cancels it, the dropdown falls back to what is rendered.
      if (requestId === navigationRequestRef.current) setPendingModel(null);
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
          renderOption={({ key, ...props }, item) => (
            <Box
              component="li"
              key={key}
              {...props}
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
      ) : null}
    </Box>
  );
};
