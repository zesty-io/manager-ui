import { Box } from "@mui/material";
import { useState } from "react";
import MonacoEditor from "react-monaco-editor/lib/editor";
import type { editor } from "monaco-editor";

type FormattedCodeProps = {
  code: string;
  language: string;
};

const MAX_HEIGHT = 400;
const PRETTIFY_LANGUAGES = ["html", "css", "less", "scss", "json"];

export const FormattedCode = ({ code, language }: FormattedCodeProps) => {
  const [height, setHeight] = useState(60);

  const handleMount = async (editor: editor.IStandaloneCodeEditor) => {
    const updateHeight = () =>
      setHeight(Math.min(editor.getContentHeight(), MAX_HEIGHT));
    editor.onDidContentSizeChange(updateHeight);
    updateHeight();

    if (!PRETTIFY_LANGUAGES.includes(language)) return;
    // Format Document is blocked while read-only, so lift it just for the run.
    try {
      editor.updateOptions({ readOnly: false });
      await editor.getAction("editor.action.formatDocument")?.run();
    } catch {
      // Best effort; the code stays as sent.
    } finally {
      editor.updateOptions({ readOnly: true });
    }
  };

  return (
    <Box
      data-cy="AIDrawerFormattedCode"
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        overflow: "hidden",
        maxWidth: "100%",
      }}
    >
      <MonacoEditor
        height={height}
        language={language}
        theme="vs-dark"
        value={code}
        editorDidMount={handleMount}
        options={{
          readOnly: true,
          domReadOnly: true,
          fontSize: 12,
          lineNumbers: "off",
          scrollBeyondLastLine: false,
          automaticLayout: true,
          wordWrap: "on",
          minimap: { enabled: false },
          // Let the wheel scroll the chat unless the snippet itself can scroll.
          scrollbar: { alwaysConsumeMouseWheel: false },
          padding: { top: 8, bottom: 8 },
        }}
      />
    </Box>
  );
};
