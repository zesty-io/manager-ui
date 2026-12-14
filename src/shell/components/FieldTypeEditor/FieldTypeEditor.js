import React from "react";
import { Box } from "@mui/material";
import { theme } from "@zesty-io/material";

import { Converter } from "./Converter";

export const FieldTypeEditor = React.memo(function FieldTypeEditor(props) {
  // Handle legacy wysiwyg_advanced field datatype
  const initialEditorType =
    props.datatype === "wysiwyg_advanced" ? "wysiwyg_basic" : props.datatype;

  return (
    <div className={props.className}>
      <Box
        sx={{
          bgcolor: "grey.100",
          border: `1px solid ${theme.palette.grey[100]}`,
          borderRadius: "4px",
          display: "flex",
          ...(props.compact && { maxHeight: "172px", overflow: "auto" }),
        }}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
      >
        <Converter
          editor={props.editor ?? initialEditorType}
          value={props.value}
          version={props.version}
          name={props.name}
          datatype={props.datatype}
          onChange={props.onChange}
          mediaBrowser={props.mediaBrowser}
          error={props.error}
          compact={props.compact}
        />
      </Box>
    </div>
  );
});
