import { Box } from "@mui/material";
import { RefObject, useEffect, useRef } from "react";

type StudioBlockDropOverlayProps = {
  iframeRef: RefObject<HTMLIFrameElement>;
  // The pointer over the canvas, in the iframe's viewport px. At most once
  // per animation frame.
  onHover: (x: number, y: number) => void;
  onLeave: () => void;
  onDrop: () => void;
};

// Covers the canvas while a block is dragged from the Blocks panel. The
// canvas is cross-origin, so the drag never enters it: this layer takes the
// drag events in the host's own document and the bridge is asked, by
// position, where the block would land.
export const StudioBlockDropOverlay = ({
  iframeRef,
  onHover,
  onLeave,
  onDrop,
}: StudioBlockDropOverlayProps) => {
  const frameRef = useRef<number | null>(null);
  const pointRef = useRef<{ x: number; y: number } | null>(null);

  const cancelFrame = () => {
    if (frameRef.current === null) return;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  };

  useEffect(() => cancelFrame, []);

  return (
    <Box
      data-cy="StudioBlockDropOverlay"
      position="absolute"
      zIndex={3}
      sx={{ inset: 0 }}
      onDragOver={(evt) => {
        evt.preventDefault();
        evt.dataTransfer.dropEffect = "copy";
        const rect = iframeRef.current?.getBoundingClientRect();
        if (!rect) return;
        pointRef.current = {
          x: evt.clientX - rect.left,
          y: evt.clientY - rect.top,
        };
        if (frameRef.current !== null) return;
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = null;
          const point = pointRef.current;
          if (point) onHover(point.x, point.y);
        });
      }}
      onDragLeave={(evt) => {
        if (evt.currentTarget.contains(evt.relatedTarget as Node)) return;
        cancelFrame();
        pointRef.current = null;
        onLeave();
      }}
      onDrop={(evt) => {
        evt.preventDefault();
        cancelFrame();
        pointRef.current = null;
        onDrop();
      }}
    />
  );
};
