import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { Box, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { StudioLayersTreeItem } from "./StudioLayersTreeItem";
import { LayersFlatRow } from "../hooks/useStudioLayersTree";
import {
  BlockDropPosition,
  LayersDropPosition,
  LayersTreeNode,
  StudioDraggingBlock,
} from "../hooks/studioTypes";

// Mirrors the canvas drag behavior: the outer bands of a row mean
// before/after, the middle means drop inside.
const EDGE_RATIO = 0.35;

const getDropPosition = (evt: DragEvent<HTMLElement>): LayersDropPosition => {
  const rect = evt.currentTarget.getBoundingClientRect();
  const topBand = rect.top + rect.height * EDGE_RATIO;
  const bottomBand = rect.bottom - rect.height * EDGE_RATIO;
  return evt.clientY < topBand
    ? "before"
    : evt.clientY > bottomBand
    ? "after"
    : "inside";
};

type StudioLayersPanelProps = {
  hasTree: boolean;
  flatRows: LayersFlatRow[];
  selectedNodeId: string | null;
  onToggle: (nodeId: string) => void;
  onSelect: (node: LayersTreeNode) => void;
  canDrop: (
    sourceId: string,
    targetId: string,
    position: LayersDropPosition
  ) => boolean;
  onDrop: (
    sourceId: string,
    targetId: string,
    position: LayersDropPosition
  ) => void;
  // Blocks selection and drag while the canvas is not the live page.
  disabled?: boolean;
  // A block dragged in from the Blocks panel. It lands before or after a row,
  // never inside one.
  draggingBlock?: StudioDraggingBlock | null;
  canInsertBlock?: (targetId: string) => boolean;
  onInsertBlock?: (targetId: string, position: BlockDropPosition) => void;
};

export const StudioLayersPanel = ({
  hasTree,
  flatRows,
  selectedNodeId,
  onToggle,
  onSelect,
  canDrop,
  onDrop,
  disabled = false,
  draggingBlock = null,
  canInsertBlock,
  onInsertBlock,
}: StudioLayersPanelProps) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragSourceIdRef = useRef<string | null>(null);
  const [dropIntent, setDropIntent] = useState<{
    targetId: string;
    position: LayersDropPosition;
  } | null>(null);

  // Keep the canvas selection visible in the tree. Depends on flatRows too so
  // it retries once the selected row is actually rendered.
  useEffect(() => {
    if (!selectedNodeId || !listRef.current) return;
    const rowEl = listRef.current.querySelector(
      `[data-node-id="${CSS.escape(selectedNodeId)}"]`
    );
    rowEl?.scrollIntoView({ block: "nearest" });
  }, [selectedNodeId, flatRows]);

  // A block drag ends in the Blocks panel, so no row hears its dragend.
  useEffect(() => {
    if (!draggingBlock) setDropIntent(null);
  }, [draggingBlock]);

  const handleRowDragStart = useCallback(
    (nodeId: string, evt: DragEvent<HTMLElement>) => {
      dragSourceIdRef.current = nodeId;
      evt.stopPropagation();
      if (evt.dataTransfer) {
        evt.dataTransfer.effectAllowed = "move";
        evt.dataTransfer.setData("text/plain", nodeId);
      }
    },
    []
  );

  const handleRowDragOver = useCallback(
    (nodeId: string, evt: DragEvent<HTMLElement>) => {
      if (draggingBlock) {
        const position = getDropPosition(evt);
        if (position === "inside" || !canInsertBlock?.(nodeId)) {
          setDropIntent((prev) => (prev?.targetId === nodeId ? null : prev));
          return;
        }
        evt.preventDefault();
        evt.stopPropagation();
        evt.dataTransfer.dropEffect = "copy";
        setDropIntent((prev) =>
          prev?.targetId === nodeId && prev.position === position
            ? prev
            : { targetId: nodeId, position }
        );
        return;
      }

      const sourceId = dragSourceIdRef.current;
      if (!sourceId) return;

      const position = getDropPosition(evt);

      if (!canDrop(sourceId, nodeId, position)) {
        setDropIntent((prev) => (prev?.targetId === nodeId ? null : prev));
        return;
      }

      evt.preventDefault();
      evt.stopPropagation();
      setDropIntent((prev) =>
        prev?.targetId === nodeId && prev.position === position
          ? prev
          : { targetId: nodeId, position }
      );
    },
    [canDrop, canInsertBlock, draggingBlock]
  );

  const handleRowDragLeave = useCallback(
    (nodeId: string, evt: DragEvent<HTMLElement>) => {
      // dragleave also fires when the pointer crosses onto a child element of
      // the row; ignore those so the drop indicator doesn't flicker — only
      // clear when actually leaving the row.
      if (evt.currentTarget.contains(evt.relatedTarget as Node)) return;
      setDropIntent((prev) => (prev?.targetId === nodeId ? null : prev));
    },
    []
  );

  const handleRowDrop = useCallback(
    (nodeId: string, evt: DragEvent<HTMLElement>) => {
      if (draggingBlock) {
        setDropIntent(null);
        const position = getDropPosition(evt);
        if (position === "inside" || !canInsertBlock?.(nodeId)) return;
        evt.preventDefault();
        evt.stopPropagation();
        onInsertBlock?.(nodeId, position);
        return;
      }

      const sourceId = dragSourceIdRef.current;
      dragSourceIdRef.current = null;
      setDropIntent(null);
      if (!sourceId) return;

      const position = getDropPosition(evt);

      if (!canDrop(sourceId, nodeId, position)) return;
      evt.preventDefault();
      onDrop(sourceId, nodeId, position);
    },
    [canDrop, canInsertBlock, draggingBlock, onDrop, onInsertBlock]
  );

  const handleRowDragEnd = useCallback(() => {
    dragSourceIdRef.current = null;
    setDropIntent(null);
  }, []);

  const { t } = useTranslation();

  return (
    <Box
      data-cy="StudioLayersPanel"
      aria-disabled={disabled || undefined}
      // React 18 drops a boolean on an attribute it does not know, and the
      // types predate `inert`.
      {...(disabled ? { inert: "" } : {})}
      width="100%"
      height="100%"
      display="flex"
      flexDirection="column"
      gap={1.25}
      boxShadow={2}
      zIndex={1}
      sx={{
        bgcolor: "grey.50",
        opacity: disabled ? 0.5 : 1,
        pointerEvents: disabled ? "none" : "auto",
        pt: 1.5,
        pb: 1.5,
        pl: 1.5,
        pr: 0.5,
      }}
    >
      <Typography fontWeight={600} fontSize={16} lineHeight="22px">
        {t("content.studioLayersPanelTitle")}
      </Typography>
      <Box
        ref={listRef}
        flex={1}
        minHeight={0}
        display="flex"
        flexDirection="column"
        gap="1px"
        sx={{ overflowY: "auto", overflowX: "hidden" }}
      >
        {/* Render nothing until the first tree arrives so the panel doesn't
            swap a loading placeholder for the list (avoids layout shift). */}
        {hasTree && !flatRows.length ? (
          <Typography fontSize={13} color="text.secondary">
            {t("content.studioLayersEmptyState")}
          </Typography>
        ) : (
          flatRows.map((row) => (
            <StudioLayersTreeItem
              key={row.node.id}
              row={row}
              dropIntent={
                dropIntent?.targetId === row.node.id
                  ? dropIntent.position
                  : null
              }
              onToggle={onToggle}
              onSelect={onSelect}
              onRowDragStart={handleRowDragStart}
              onRowDragOver={handleRowDragOver}
              onRowDragLeave={handleRowDragLeave}
              onRowDrop={handleRowDrop}
              onRowDragEnd={handleRowDragEnd}
            />
          ))
        )}
      </Box>
    </Box>
  );
};
