import { useEffect, useState } from "react";
import ReactJson from "react-json-view";
import { Box } from "@mui/material";

export function JSONPreview(props) {
  const [json, setJson] = useState({});

  useEffect(() => {
    const apiKey = props.settings.find(
      (setting) => setting.key === "basic_content_api_key" && setting.value
    );

    let headers = {};
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey.value}`;
    }

    fetch(props.src, {
      headers,
    })
      .then((response) => response.json())
      .then((data) => setJson(data));
  }, [props.src]);

  return (
    <Box sx={{ bgcolor: "common.white", height: "100%", overflow: "auto" }}>
      <ReactJson src={json} />
    </Box>
  );
}
