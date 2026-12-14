import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import {
  Box,
  Drawer,
  IconButton,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { DragEvent, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useGetContentModelItemsQuery,
  useGetContentModelsQuery,
} from "shell/services/instance";
import { ContentItem, ContentModel } from "shell/services/types";
import blockPlaceholder from "../../../../public/images/blockPlaceholder.png";
import { StudioDraggingBlock } from "../hooks/studioTypes";

type StudioBlocksPanelProps = {
  drawerWidth: number;
  onClose: () => void;
  onVariantDragStart: (block: StudioDraggingBlock) => void;
  onVariantDragEnd: () => void;
};

type BlockRowProps = {
  dataCy: string;
  label: string;
  thumbnail: string;
  onClick?: () => void;
  onDragStart?: (evt: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
};

const BlockRow = ({
  dataCy,
  label,
  thumbnail,
  onClick,
  onDragStart,
  onDragEnd,
}: BlockRowProps) => (
  <Box
    data-cy={dataCy}
    draggable={onDragStart ? true : undefined}
    onClick={onClick}
    onDragStart={onDragStart}
    onDragEnd={onDragEnd}
    display="flex"
    alignItems="center"
    gap={1}
    minHeight={56}
    py={1}
    px={1.5}
    borderRadius={1}
    sx={(theme) => ({
      cursor: onDragStart ? "grab" : "pointer",
      "&:hover": {
        bgcolor: alpha(theme.palette.primary.main, 0.04),
        "& .StudioBlockRowLabel": { color: "primary.main" },
      },
    })}
  >
    <Box
      component="img"
      src={thumbnail}
      alt=""
      // The row is the drag source; a native image drag would bypass it.
      draggable={false}
      width={60}
      height={40}
      borderRadius={1}
      flexShrink={0}
      sx={{ objectFit: "cover", bgcolor: "grey.200" }}
    />
    <Typography
      className="StudioBlockRowLabel"
      variant="body3"
      fontWeight={600}
      color="text.primary"
      noWrap
      flex={1}
      minWidth={0}
    >
      {label}
    </Typography>
    <ChevronRightRounded
      sx={{ fontSize: 16, color: "action.active", flexShrink: 0 }}
    />
  </Box>
);

const RowsLoading = () => (
  <Stack>
    {[0, 1, 2].map((key) => (
      <Skeleton key={key} variant="rounded" height={56} sx={{ mb: 0.5 }} />
    ))}
  </Stack>
);

// The Blocks panel: the instance's block models, then one model's variants.
// A variant row is a drag source only; dropping it on the canvas or the
// Layers panel is handled by StudioWrapper.
export const StudioBlocksPanel = ({
  drawerWidth,
  onClose,
  onVariantDragStart,
  onVariantDragEnd,
}: StudioBlocksPanelProps) => {
  const { t } = useTranslation();
  const [selectedBlock, setSelectedBlock] = useState<ContentModel | null>(null);
  // Offscreen chip the browser snapshots as the drag image.
  const dragChipRef = useRef<HTMLDivElement | null>(null);

  // currentData, not data: data keeps the previous answer while a new one
  // loads, which would show one block's variants under another's name.
  const { currentData: models, isFetching: isFetchingModels } =
    useGetContentModelsQuery();
  const blocks = useMemo(
    () =>
      (models || [])
        .filter((model) => model.type === "block")
        .sort((a, b) => (a.label || "").localeCompare(b.label || "")),
    [models]
  );

  const { currentData: variants, isFetching: isFetchingVariants } =
    useGetContentModelItemsQuery(
      { modelZUID: selectedBlock?.ZUID ?? "" },
      { skip: !selectedBlock }
    );

  const variantLabel = (variant: ContentItem) =>
    variant.web?.metaTitle || variant.meta?.ZUID || "";

  const handleVariantDragStart = (
    variant: ContentItem,
    evt: DragEvent<HTMLElement>
  ) => {
    if (!selectedBlock) return;
    const block: StudioDraggingBlock = {
      modelName: selectedBlock.name,
      modelLabel: selectedBlock.label || selectedBlock.name,
      variantZUID: variant.meta.ZUID,
      variantLabel: variantLabel(variant),
    };
    evt.dataTransfer.effectAllowed = "copy";
    evt.dataTransfer.setData("text/plain", block.variantLabel);
    const chip = dragChipRef.current;
    if (chip) {
      chip.textContent = block.variantLabel;
      evt.dataTransfer.setDragImage(chip, 16, 17);
    }
    onVariantDragStart(block);
  };

  const renderBody = () => {
    if (!selectedBlock) {
      if (!models && isFetchingModels) return <RowsLoading />;
      if (!blocks.length) {
        return (
          <Typography variant="body2" color="text.secondary">
            {t("content.studioBlocksEmpty")}
          </Typography>
        );
      }
      return blocks.map((block) => (
        <BlockRow
          key={block.ZUID}
          dataCy="StudioBlockRow"
          label={block.label || block.name}
          thumbnail={blockPlaceholder}
          onClick={() => setSelectedBlock(block)}
        />
      ));
    }

    if (!variants && isFetchingVariants) return <RowsLoading />;
    if (!variants?.length) {
      return (
        <Typography variant="body2" color="text.secondary">
          {t("content.studioBlockVariantsEmpty")}
        </Typography>
      );
    }
    return variants.map((variant) => (
      <BlockRow
        key={variant.meta.ZUID}
        dataCy="StudioBlockVariantRow"
        label={variantLabel(variant)}
        thumbnail={(variant.data?.og_image as string) || blockPlaceholder}
        onDragStart={(evt) => handleVariantDragStart(variant, evt)}
        onDragEnd={onVariantDragEnd}
      />
    ));
  };

  return (
    <Drawer
      data-cy="StudioBlocksPanel"
      variant="permanent"
      anchor="right"
      PaperProps={{
        sx: {
          overflow: "hidden",
          position: "relative",
          width: drawerWidth,
          boxSizing: "border-box",
          borderLeft: (theme) => `1px solid ${theme.palette.border}`,
          backgroundColor: (theme) => theme.palette.grey[50],
        },
      }}
    >
      <Box height="100%" display="flex" flexDirection="column" p={3} gap={3}>
        <Stack direction="row" alignItems="center" spacing={1} minHeight={36}>
          {selectedBlock ? (
            <IconButton
              data-cy="StudioBlocksBack"
              aria-label={t("content.studioBlocksBackAriaLabel")}
              onClick={() => setSelectedBlock(null)}
              size="small"
            >
              <ArrowBackRounded />
            </IconButton>
          ) : null}
          <Typography
            data-cy="StudioBlocksPanelTitle"
            variant="subtitle1"
            fontWeight="600"
            noWrap
            flex={1}
            minWidth={0}
          >
            {selectedBlock
              ? selectedBlock.label || selectedBlock.name
              : t("content.studioBlocksPanelTitle")}
          </Typography>
          <IconButton
            data-cy="StudioBlocksPanelClose"
            aria-label={t("content.studioBlocksPanelCloseAriaLabel")}
            onClick={onClose}
            size="small"
          >
            <CloseRounded />
          </IconButton>
        </Stack>
        <Box flex={1} minHeight={0} sx={{ overflowY: "auto" }}>
          {renderBody()}
        </Box>
      </Box>
      <Box
        ref={dragChipRef}
        aria-hidden
        sx={{
          position: "fixed",
          top: -1000,
          left: -1000,
          px: 1.5,
          py: 1,
          borderRadius: 1,
          bgcolor: "common.white",
          boxShadow: 2,
          typography: "body3",
          fontWeight: 600,
          color: "text.primary",
          whiteSpace: "nowrap",
          pointerEvents: "none",
        }}
      />
    </Drawer>
  );
};
