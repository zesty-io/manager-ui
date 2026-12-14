import React, { useCallback, useEffect, useState } from "react";
import { Box } from "@mui/material";
import { theme } from "@zesty-io/material";

export function MarkdownEditor(props) {
  // NOTE: controlled component
  const [value, setValue] = useState(props.value);
  const onInput = useCallback((evt) => {
    setValue(evt.target.value);

    // emit change to listeners
    props.onChange(evt.target.value);
  });

  // update value if the version changes
  useEffect(() => setValue(props.value), [props.version, props.value]);

  return (
    <Box
      component="textarea"
      data-cy="markdownEditorTextarea"
      sx={{
        width: "100%",
        border: props.error
          ? `1px solid ${theme.palette.error.main}`
          : `4px solid ${theme.palette.grey[200]}`,
        borderRadius: "4px",
        flex: 1,
        minHeight: props.compact ? "172px" : "800px",
        maxHeight: props.compact ? "172px" : "800px",
        px: 1.5,
        py: 1,
        typography: "body2",
        fontFamily: "Verdana, Arial, sans-serif",
        lineHeight: "normal",
        letterSpacing: "0px",
      }}
      placeholder={props.placeholder}
      value={value}
      onInput={onInput}
      onSubmit={(evt) => evt.preventDefault()}
    />
  );
}
