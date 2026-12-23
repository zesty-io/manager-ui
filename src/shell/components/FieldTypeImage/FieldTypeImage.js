import React, { Fragment } from "react";
import { withTranslation } from "react-i18next";
import { Box } from "@mui/material";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTimes, faPlus } from "@fortawesome/free-solid-svg-icons";

import { Button } from "shell/components/legacy/Button";

const warnBorder = (theme) => `solid 1px ${theme.palette.error.main}`;

const fileSx = {
  bgcolor: "grey.700",
  borderRadius: "3px 3px 3px 0",
  height: 200,
  width: 200,
  mt: 0.75,
  overflow: "hidden",
  position: "relative",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const checkerboard = (theme) => {
  const tileColor = theme.palette.grey[100];
  const diagonalTiles = `linear-gradient(45deg, ${tileColor} 25%, transparent 25%, transparent 75%, ${tileColor} 75%, ${tileColor})`;
  return `${diagonalTiles}, ${diagonalTiles}`;
};

const imageSx = {
  backgroundImage: checkerboard,
  backgroundPosition: "0 0, 10px 10px",
  backgroundSize: "21px 21px",
  maxWidth: "100%",
  maxHeight: "100%",
};

class FieldTypeImageBase extends React.PureComponent {
  static defaultProps = {
    images: [], // Array of image ZUIDs
    limit: 1,
    label: "",
  };

  addImage = (images) => {
    const imageZUIDs = images.map((image) => image.id);

    if (this.props.onChange) {
      this.props.onChange(
        [...this.props.images, ...imageZUIDs].join(","),
        this.props.name,
        this.props.datatype
      );
    } else {
      throw new Error("missing remove image action");
    }
  };

  removeImage = (ZUID) => {
    if (this.props.onChange) {
      this.props.onChange(
        this.props.images.filter((image) => image !== ZUID).join(","),
        this.props.name,
        this.props.datatype
      );
    } else {
      throw new Error("missing remove image action");
    }
  };

  render() {
    const { t } = this.props;
    const maxImages = this.props.limit || 1;
    const imageCount = this.props.images.length;

    return (
      <Fragment>
        {imageCount > maxImages && (
          <Box component="p" sx={{ color: "error.main", fontWeight: 900 }}>
            {t("shell.imageFieldLimit", { count: maxImages })}
          </Box>
        )}

        <Box
          sx={{
            bgcolor: "common.white",
            ...(imageCount > maxImages && {
              border: warnBorder,
              "&:active, &:focus, &:hover": { border: warnBorder },
            }),
          }}
        >
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
            {/*
              <h3>Drop images here to upload them to your media</h3>
              <input type="file" className={styles.DropZone} />
            */}
            {this.props.images.map((ZUID, i) => {
              return (
                <Image
                  key={i}
                  imageZUID={ZUID}
                  width="200"
                  height="200"
                  removeImage={this.removeImage}
                  resolveImage={this.props.resolveImage}
                />
              );
            })}

            {new Array(Math.max(0, maxImages - imageCount))
              .fill(0)
              .map((el, i) => (
                <ImageSkeleton
                  key={i}
                  {...this.props}
                  addImage={this.addImage}
                />
              ))}
          </Box>
        </Box>
      </Fragment>
    );
  }
}

export const FieldTypeImage = withTranslation()(FieldTypeImageBase);

function Image(props) {
  return (
    <Box
      component="figure"
      sx={{
        ...fileSx,
        "& > button": {
          py: 1,
          px: 1.25,
          position: "absolute",
          top: 0,
          right: 0,
        },
      }}
    >
      {props.imageZUID.substr(0, 4) === "http" ? (
        <Box component="img" sx={imageSx} src={props.imageZUID} />
      ) : (
        <Box
          component="img"
          sx={imageSx}
          src={props.resolveImage(props.imageZUID, props.width, props.height)}
        />
      )}

      <Button onClick={() => props.removeImage(props.imageZUID)}>
        <FontAwesomeIcon icon={faTimes} />
      </Button>
    </Box>
  );
}

function ImageSkeleton(props) {
  return (
    <Box
      component="figure"
      sx={{
        ...fileSx,
        bgcolor: "grey.100",
        "& button": {
          width: "100%",
          height: "100%",
          p: 0,
          alignItems: "center",
          justifyContent: "center",
          bgcolor: "transparent",
          boxShadow: "none",
          "& svg": { color: "grey.600" },
          "&:hover": { boxShadow: "none", bgcolor: "grey.200" },
        },
      }}
    >
      <Button
        onClick={() =>
          props.mediaBrowser({
            callback: props.addImage,
            ids: props.value,
            name: props.name,
            displayName: props.label,
            limit: props.limit,
            lock: props.locked,
          })
        }
      >
        <FontAwesomeIcon icon={faPlus} />
      </Button>
    </Box>
  );
}
