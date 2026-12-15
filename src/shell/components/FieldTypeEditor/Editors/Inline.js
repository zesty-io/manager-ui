import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Box } from "@mui/material";

// import { HtmlEditor } from "@aeaton/react-prosemirror";
import { HtmlEditor } from "./react-prosemirror/HtmlEditor";
import { Floater } from "@aeaton/react-prosemirror";
import { MenuBar, menuBarClasses } from "./react-prosemirror/MenuBar";

import { schema } from "./react-prosemirror-schema";
import { plugins } from "./react-prosemirror-plugins";
import { inline } from "./react-prosemirror-menu";

import { ImageResizeView } from "./prosemirror-views/ImageResizeView";
import { IframeResizeView } from "./prosemirror-views/IframeResizeView";
import { VideoResizeView } from "./prosemirror-views/VideoResizeView";

export function InlineEditor(props) {
  const { t } = useTranslation();

  // NOTE: only recreate options, which cause prosemirror update,
  // when the version changes. Otherwise prosemirror manages
  // it's own internal document model
  const options = useMemo(() => {
    return { plugins, schema };
  }, [props.version]);

  return (
    <Box
      sx={{
        width: "100%",
        border: props.error ? 1 : 0,
        borderColor: "error.main",
      }}
    >
      <HtmlEditor
        options={options}
        value={props.value}
        version={props.version}
        onChange={props.onChange}
        render={({ editor, view }) => (
          <Box
            component="section"
            sx={{
              flex: 1,
              [`& .${menuBarClasses.button}`]: { fontWeight: "bold" },
            }}
          >
            <Floater view={view}>
              <MenuBar
                menu={inline({ mediaBrowser: props.mediaBrowser, t })}
                view={view}
              />
            </Floater>
            {editor}
          </Box>
        )}
        nodeViews={{
          image(node, view, getPos) {
            return new ImageResizeView(node, view, getPos);
          },
          iframe(node, view, getPos) {
            return new IframeResizeView(node, view, getPos);
          },
          video(node, view, getPos) {
            return new VideoResizeView(node, view, getPos);
          },
        }}
      />
    </Box>
  );
}
