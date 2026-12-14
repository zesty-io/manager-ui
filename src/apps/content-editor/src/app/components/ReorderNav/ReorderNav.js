import { Component } from "react";
import { connect } from "react-redux";
import { withTranslation } from "react-i18next";

import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogActions,
  Typography,
  Stack,
  IconButton,
} from "@mui/material";
import FastRewindIcon from "@mui/icons-material/FastRewind";
import SaveIcon from "@mui/icons-material/Save";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";

import DragList from "./DragComponents/DragList";

import { request } from "utility/request";
import { notify } from "shell/store/notifications";
import { instanceApi } from "../../../../../../shell/services/instance";

class ReorderNav extends Component {
  state = {
    current: "root",
    root: [
      ...Object.keys(this.props.nav).map((itemZUID) => {
        return {
          label: this.props.nav[itemZUID].label,
          ZUID: this.props.nav[itemZUID].ZUID,
          children: this.props.nav[itemZUID].children,
        };
      }),
    ].filter((item) => item.ZUID !== "Headless"),
    dirty: false,
    requesting: false,
  };

  requestForReorder = () => {
    this.setState({ requesting: true });
    const sortedNodes = this.state[this.state.current].map((item, index) => {
      return {
        zuid: item.ZUID,
        sort: index,
      };
    });
    request(`${CONFIG.API_INSTANCE}/env/nav`, {
      body: { data: sortedNodes },
      json: true,
    })
      .then(() => {
        this.props.dispatch({
          type: "REORDER_NAV",
        });
        this.props.dispatch(
          notify({
            message: this.props.t("content.reorderNavSaved"),
            kind: "save",
          })
        );
        this.setState({
          dirty: false,
          requesting: false,
        });
      })
      .catch((err) => {
        this.props.dispatch(
          notify({
            message: this.props.t("content.reorderNavSaveError"),
            kind: "error",
          })
        );
        this.setState({ requesting: false });
      })
      .finally(() =>
        this.props.dispatch(instanceApi.util.invalidateTags(["ContentNav"]))
      );
  };

  handleNestChange = (name) => {
    // set a key on state to the nesting level indicated
    // set 'current' to that ZUID
    if (this.state.current !== "root") {
      return this.setState({
        [name]: [
          ...this.state[this.state.current].find((item) => item.ZUID === name)
            .children,
        ],
        current: name,
      });
    }
    this.setState({
      [name]: [...this.props.nav.find((item) => item.ZUID === name).children],
      current: name,
    });
  };

  handleMove = (draggedZUID, hoveredZUID) => {
    if (!draggedZUID || !hoveredZUID) {
      return;
    }

    const hoveredIndex = [...this.state[this.state.current]].findIndex(
      (i) => i.ZUID === hoveredZUID
    );
    const draggedIndex = [...this.state[this.state.current]].findIndex(
      (i) => i.ZUID === draggedZUID
    );
    const draggedItemData = [...this.state[this.state.current]].find(
      (i) => i.ZUID === draggedZUID
    );
    const _items = [...this.state[this.state.current]];

    _items.splice(draggedIndex, 1);
    _items.splice(hoveredIndex, 0, draggedItemData);

    this.setState({
      [this.state.current]: _items,
      dirty: true,
    });
  };

  render() {
    const { t } = this.props;
    return (
      this.props.isOpen && (
        <Dialog
          data-cy="reorder_nav_modal"
          open
          onClose={this.props.toggleOpen}
          sx={{ overflowY: "auto" }}
        >
          <DialogTitle component="div">
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="flex-start"
            >
              <Typography variant="h5">
                {t("content.reorderNavTitle")}
              </Typography>
              <IconButton
                data-cy="close_reorder_nav"
                size="small"
                onClick={this.props.toggleOpen}
              >
                <CloseRoundedIcon fontSize="small" />
              </IconButton>
            </Stack>
          </DialogTitle>
          <DialogContent
            sx={{
              maxHeight: "70vh",
              "& ul li:hover": { cursor: "move", color: "grey.600" },
            }}
          >
            <DragList
              handleNestChange={this.handleNestChange}
              handleMove={this.handleMove}
            >
              {this.state[this.state.current]}
            </DragList>
          </DialogContent>
          <DialogActions
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Button
              variant="contained"
              onClick={() => this.setState({ current: "root" })}
              disabled={this.state.current === "root"}
              startIcon={<FastRewindIcon />}
            >
              {t("content.reorderNavReturnToRoot")}
            </Button>
            <Button
              variant="contained"
              color="success"
              onClick={this.requestForReorder}
              disabled={!this.state.dirty || this.state.requesting}
              startIcon={<SaveIcon />}
            >
              {t("content.reorderNavSaveChanges")}
            </Button>
          </DialogActions>
        </Dialog>
      )
    );
  }
}

export default connect((state) => {
  return { nav: state.navContent.nav };
})(withTranslation()(ReorderNav));
