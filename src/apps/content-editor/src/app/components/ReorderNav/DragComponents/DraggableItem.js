import { Component } from "react";
import { Box } from "@mui/material";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowsAlt, faCaretRight } from "@fortawesome/free-solid-svg-icons";

export default class DraggableItem extends Component {
  render() {
    const { ZUID, label, children, handleNestChange, ...rest } = this.props;
    return (
      <Box
        component="li"
        {...rest}
        sx={{ display: "flex", alignItems: "center", my: 1 }}
      >
        <FontAwesomeIcon icon={faArrowsAlt} style={{ marginRight: 8 }} />

        {children.length ? (
          <Box
            component="span"
            sx={{
              display: "flex",
              alignItems: "center",
              color: "info.main",
              "&:hover": { color: "info.dark" },
              "&& svg": { m: 0, width: 18, height: 18 },
            }}
            onClick={() => {
              handleNestChange(ZUID);
            }}
          >
            {label}
            <FontAwesomeIcon icon={faCaretRight} />
          </Box>
        ) : (
          <span>{label}</span>
        )}
      </Box>
    );
  }
}
