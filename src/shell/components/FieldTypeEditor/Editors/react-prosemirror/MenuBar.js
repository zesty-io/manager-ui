import React from "react";
import map from "lodash/map";
import classnames from "classnames";
import { Box } from "@mui/material";
import { theme } from "@zesty-io/material";

export const menuBarClasses = {
  group: "MenuBar-group",
  button: "MenuBar-button",
  active: "MenuBar-active",
  dropdown: "MenuBar-dropdown",
  dropdownMenuRow: "MenuBar-dropdownMenuRow",
  dropdownControl: "MenuBar-dropdownControl",
  dropdownMenu: "MenuBar-dropdownMenu",
};

const c = menuBarClasses;

// `& :where(.x)` weighs the same as the bare `.x` of the stylesheet this
// replaced, so the Floater's own `:last-child` margin reset still wins.
// Order matters: later rules of equal weight win.
const barSx = {
  m: 0.625,
  display: "flex",
  alignItems: "baseline",
  flexWrap: "wrap",

  [`& :where(.${c.group})`]: {
    mr: 0.625,
    mb: 0.625,
  },

  [`& :where(.${c.button})`]: {
    bgcolor: "common.white",
    border: "none",
    fontSize: theme.typography.body1.fontSize,
    cursor: "pointer",
    color: "grey.500",
    borderRadius: 0,
    py: 0.625,
    px: 1.25,
    lineHeight: "21px",
  },
  [`& :where(.${c.button}):hover`]: {
    color: "common.black",
    bgcolor: "grey.100",
  },
  [`& :where(.${c.button}).${c.active}`]: {
    color: "common.black",
  },
  [`& :where(.${c.button}):disabled`]: {
    color: "grey.300",
  },

  [`& :where(.${c.dropdown}), & :where(.${c.dropdownMenuRow})`]: {
    display: "inline-block",
    position: "relative",
  },
  [`& :where(.${c.dropdown}) .${c.dropdownMenu}, & :where(.${c.dropdownMenuRow}) .${c.dropdownMenu}`]:
    {
      display: "none",
      position: "absolute",
      bgcolor: "common.white",
      color: "grey.500",
      border: `1px solid ${theme.palette.grey[400]}`,
      p: 0.25,
      zIndex: 15,
      minWidth: "6em",
      fontSize: theme.typography.body1.fontSize,
    },

  [`& :where(.${c.dropdownControl})`]: {
    cursor: "pointer",
    position: "relative",
    pr: 1.875,
  },
  [`& :where(.${c.dropdownControl}):after`]: {
    content: '""',
    borderLeft: "4px solid transparent",
    borderRight: "4px solid transparent",
    borderTop: "4px solid currentColor",
    opacity: 0.6,
    position: "absolute",
    right: "4px",
    top: "calc(50% - 2px)",
  },

  [`& :where(.${c.dropdown}):hover .${c.dropdownMenu}, & :where(.${c.dropdown}) .${c.dropdownControl}:hover + .${c.dropdownMenu}, & :where(.${c.dropdown}) .${c.dropdownMenu}:hover`]:
    {
      display: "flex",
      alignItems: "flex-start",
      flexDirection: "column",
      flexWrap: "nowrap",
      width: "auto",
    },
  [`& :where(.${c.dropdown}).${c.dropdownMenuRow}:hover .${c.dropdownMenu}, & :where(.${c.dropdown}).${c.dropdownMenuRow} .${c.dropdownControl}:hover + .${c.dropdownMenu}, & :where(.${c.dropdown}).${c.dropdownMenuRow} .${c.dropdownMenu}:hover`]:
    {
      display: "flex",
      alignItems: "flex-start",
      flexDirection: "row",
      flexWrap: "wrap",
      width: "35em",
    },
};

const Button = (view) => (item, key) =>
  (
    <button
      key={key}
      type={"button"}
      className={classnames({
        [c.button]: true,
        [c.active]: item.active && item.active(view.state),
      })}
      title={item.title}
      disabled={item.enable && !item.enable(view.state)}
      onMouseDown={(e) => {
        e.preventDefault();
        item.run(view.state, view.dispatch, view);
      }}
    >
      {item.content}
    </button>
  );

export const MenuBar = ({ menu, children, view }) => (
  <Box sx={barSx}>
    {children && <span className={c.group}>{children}</span>}

    {map(menu, (item, key) => {
      if (key.includes("_dropdown")) {
        return (
          <span
            key={key}
            className={classnames(
              c.group,
              c.dropdown,
              item.classname === "dropdown-menu-row" && c.dropdownMenuRow
            )}
          >
            <span
              className={classnames({
                [c.button]: true,
                [c.active]: item.active && item.active(state),
                [c.dropdownControl]: true,
              })}
              title={item.title}
            >
              {item.content}
            </span>

            <div className={c.dropdownMenu}>
              {map(item.children, Button(view))}
            </div>
          </span>
        );
      } else {
        return (
          <span key={key} className={c.group}>
            {map(item, Button(view))}
          </span>
        );
      }
    })}
  </Box>
);
