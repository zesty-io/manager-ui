import { Component } from "react";
import { Box } from "@mui/material";
import DraggableItem from "./DraggableItem";

export default class DragList extends Component {
  state = {
    source: "",
    target: "",
  };

  render() {
    return (
      <Box
        component="ul"
        sx={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          overflowY: "auto",
        }}
        onDragOver={(event) => {
          event.stopPropagation();
        }}
      >
        {this.props.children.map((item, i) => {
          const { parentZUID, contentModelZUID, ...rest } = item;
          return (
            <DraggableItem
              {...rest}
              key={item.ZUID}
              id={item.ZUID}
              draggable={true}
              onDrag={(event) => event.preventDefault()}
              onDragStart={(event) => {
                // firefox requires this event, it does nothing
                event.dataTransfer.setData("text", "");
              }}
              onDragOver={(event) => {
                event.preventDefault();
              }}
              onDragEnd={(evt) => {
                evt.preventDefault();
                this.props.handleMove(item.ZUID, this.state.target);
              }}
              onDragEnter={(evt) => {
                evt.preventDefault();
                this.setState({ target: item.ZUID });
              }}
              onDrop={this.drop}
              handleNestChange={this.props.handleNestChange}
            />
          );
        })}
      </Box>
    );
  }
}
