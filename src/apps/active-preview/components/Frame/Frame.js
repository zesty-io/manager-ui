import { Fragment, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Box, CircularProgress, Typography } from "@mui/material";
import iphone14 from "../../../../../public/images/iphone-14.png";
import iphone14cam from "../../../../../public/images/iphone-14-camera.png";
import iphone14pro from "../../../../../public/images/iphone-14-pro.png";
import iphone14proCam from "../../../../../public/images/iphone-14-pro-camera.png";
import ipad from "../../../../../public/images/ipad.png";
import pixel7 from "../../../../../public/images/pixel-7.png";
import pixel7cam from "../../../../../public/images/pixel-7-camera.png";

const blurSx = { filter: "blur(3px)" };
const screenSx = { width: "100%", height: "100%", position: "relative" };
const cameraSx = { position: "absolute", zIndex: 1 };
const webContentSx = { height: "100%", width: "100%", overflow: "hidden" };

// Landscape container metrics per device: the screen size turned sideways,
// shifted back into the device image after the 90deg rotation.
const landscapeSx = {
  iphone14: {
    width: "842px",
    height: "389px",
    marginLeft: "-227px",
    marginTop: "226px",
  },
  iphone14pro: {
    width: "845px",
    height: "390px",
    marginLeft: "-227px",
    marginTop: "227px",
  },
  ipad: {
    width: "1367px",
    height: "1027px",
    marginLeft: "-170px",
    marginTop: "170px",
  },
  pixel7: {
    width: "1322px",
    height: "617px",
    marginLeft: "-353px",
    marginTop: "353px",
  },
};

const LoadingComponent = ({ noDomain }) => {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        zIndex: 2,
        boxSizing: "border-box",
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <CircularProgress />
      {!noDomain && (
        <Typography variant="h5" fontWeight={600} mt={1.5}>
          {t("activePreview.findingDomain")}
        </Typography>
      )}
    </Box>
  );
};

const getTemplates = (t) => ({
  NoTemplate: {
    option: t("activePreview.noTemplate"),
    template: () => (
      <div>
        <h1>{t("activePreview.noTemplateSelected")}</h1>
      </div>
    ),
  },

  /**
   * To add a new template
   * 1) copy existing template
   * 2) alter markup to match mobile device
   * 3) change object key and name references to new model
   */
  iphone14: {
    option: (
      <Box display="flex" justifyContent="space-between" width="100%">
        {/* eslint-disable-next-line i18next/no-literal-string -- device name, brand token */}
        <Box>iPhone 14</Box>
        {/* eslint-disable-next-line i18next/no-literal-string -- pixel dimensions, not prose */}
        <Box>437 x 883</Box>
      </Box>
    ),
    template: (props) => {
      return (
        <div
          style={{
            backgroundImage: `url('${iphone14}')`,
            backgroundRepeat: "no-repeat",
            // Width needs to be the same as the height on landscape so that device image is not cut off
            width: props.isLandscape ? "883px" : "437px",
            height: "883px",
            margin: "auto",
            transform: props.isLandscape
              ? "rotate(-90deg) translateX(40%)"
              : "rotate(0deg)",
            transition: "transform 200ms",
            marginTop: "16px",
          }}
        >
          <Box
            sx={screenSx}
            style={{
              width: "389px",
              height: "842px",
              padding: "21px 0 0 24px",
            }}
          >
            <Box
              component="img"
              sx={cameraSx}
              src={iphone14cam}
              style={{
                left: "132px",
                top: "19px",
              }}
            />
            <Box
              sx={webContentSx}
              style={{
                borderRadius: "47px",
              }}
            >
              {props.partial()}
            </Box>
          </Box>
        </div>
      );
    },
  },
  iphone14pro: {
    option: (
      <Box display="flex" justifyContent="space-between" width="100%">
        {/* eslint-disable-next-line i18next/no-literal-string -- device name, brand token */}
        <Box>iPhone 14 Pro</Box>
        {/* eslint-disable-next-line i18next/no-literal-string -- pixel dimensions, not prose */}
        <Box>437 x 883</Box>
      </Box>
    ),
    template: (props) => {
      return (
        <div
          style={{
            backgroundImage: `url('${iphone14pro}')`,
            backgroundRepeat: "no-repeat",
            // Width needs to be the same as the height on landscape so that device image is not cut off
            width: props.isLandscape ? "883px" : "434px",
            height: "883px",
            margin: "auto",
            transform: props.isLandscape
              ? "rotate(-90deg) translateX(40%)"
              : "rotate(0deg)",
            transition: "transform 200ms",
            marginTop: "16px",
          }}
        >
          <Box
            sx={screenSx}
            style={{
              padding: "19px 0 0 22px",
              width: "390px",
              height: "845px",
            }}
          >
            <Box
              component="img"
              sx={cameraSx}
              src={iphone14proCam}
              style={{
                left: "154px",
                top: "30px",
              }}
            />
            <Box
              sx={webContentSx}
              style={{
                borderRadius: "53px",
              }}
            >
              {props.partial()}
            </Box>
          </Box>
        </div>
      );
    },
  },
  ipad: {
    option: (
      <Box display="flex" justifyContent="space-between" width="100%">
        {/* eslint-disable-next-line i18next/no-literal-string -- device name, brand token */}
        <Box>iPad Pro</Box>
        {/* eslint-disable-next-line i18next/no-literal-string -- pixel dimensions, not prose */}
        <Box>1158 x 1494</Box>
      </Box>
    ),
    template: (props) => {
      return (
        <div
          style={{
            backgroundImage: `url('${ipad}')`,
            backgroundRepeat: "no-repeat",
            // Width needs to be the same as the height on landscape so that device image is not cut off
            width: props.isLandscape ? "1494px" : "1158px",
            height: "1494px",
            margin: "auto",
            transform: props.isLandscape
              ? "rotate(-90deg) translateX(20%)"
              : "rotate(0deg)",
            transition: "transform 200ms",
            marginTop: "16px",
          }}
        >
          <Box
            sx={screenSx}
            style={{
              width: "1027px",
              height: "1367px",
              overflow: "hidden",
              padding: "50px 0 0 46px",
            }}
          >
            <Box
              sx={webContentSx}
              style={{
                borderRadius: "22px",
              }}
            >
              {props.partial()}
            </Box>
          </Box>
        </div>
      );
    },
  },
  pixel7: {
    option: (
      <Box display="flex" justifyContent="space-between" width="100%">
        {/* eslint-disable-next-line i18next/no-literal-string -- device name, brand token */}
        <Box>Pixel 7</Box>
        {/* eslint-disable-next-line i18next/no-literal-string -- pixel dimensions, not prose */}
        <Box>648 x 1373</Box>
      </Box>
    ),
    template: (props) => {
      return (
        <div
          style={{
            backgroundImage: `url('${pixel7}')`,
            backgroundRepeat: "no-repeat",
            // Width needs to be the same as the height on landscape so that device image is not cut off
            width: props.isLandscape ? "1373px" : "648px",
            height: "1373px",
            margin: "auto",
            transform: props.isLandscape
              ? "rotate(-90deg) translateX(40%)"
              : "rotate(0deg)",
            transition: "transform 200ms",
            marginTop: "16px",
          }}
        >
          <Box
            sx={screenSx}
            style={{
              padding: "25px 0 0 13px",
              height: "1322px",
              width: "617px",
            }}
          >
            <Box
              component="img"
              sx={cameraSx}
              src={pixel7cam}
              style={{
                left: "306px",
                top: "37px",
              }}
            />
            <Box
              sx={webContentSx}
              style={{
                borderRadius: "25px",
              }}
            >
              {props.partial()}
            </Box>
          </Box>
        </div>
      );
    },
  },
});

export function Frame(props) {
  const { t } = useTranslation();
  const [frameLoading, setFrameLoading] = useState(true);
  const [routePath, setRoutePath] = useState("");
  const loading = props?.isLoading || frameLoading;
  const templates = getTemplates(t);

  useEffect(() => {
    setFrameLoading(true);
    setRoutePath(`${props?.domain}${props?.route}`);
  }, [props?.domain, props?.route, props?.device]);

  return (
    <Fragment>
      {props.device === "fullscreen" ? (
        <>
          <Box
            component="iframe"
            sx={{
              position: "relative",
              height: "100%",
              width: "100%",
              ...(props.blur && blurSx),
            }}
            src={routePath}
            scrolling="yes"
            frameBorder="0"
            onLoad={() => setFrameLoading(false)}
            style={{
              transform: `scale(${props.zoom})`,
              width: `${100 / props.zoom}%`,
              height: `${100 / props.zoom}%`,
              left: `${(100 - 100 / props.zoom) / 2}%`,
              top: `${(100 - 100 / props.zoom) / 2}%`,
              opacity: loading ? 0 : 1,
            }}
          />
          {loading && <LoadingComponent noDomain={props?.domain !== "error"} />}
        </>
      ) : (
        <>
          {templates[props.device].template({
            isLandscape: props.rotate,
            partial: () => {
              return (
                <Box
                  sx={
                    props.rotate
                      ? {
                          transform: "rotate(90deg)",
                          ...landscapeSx[props.device],
                        }
                      : {
                          transform: "rotate(0deg)",
                          height: "100%",
                          width: "100%",
                        }
                  }
                  style={{
                    overflow: "hidden",
                    position: "relative",
                  }}
                >
                  <Box
                    component="iframe"
                    key={props.device}
                    sx={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      height: "100%",
                      // pushes the scrollbar out of view to mimic a mobile device
                      width: "calc(100% + 15px)",
                      overflowY: "scroll",
                      backgroundSize: "50%",
                      ...(props.blur && blurSx),
                    }}
                    style={{
                      transform: `scale(${props.zoom})`,
                      width: `${100 / props.zoom}%`,
                      height: `${100 / props.zoom}%`,
                      left: `${(100 - 100 / props.zoom) / 2}%`,
                      top: `${(100 - 100 / props.zoom) / 2}%`,
                      opacity: loading ? 0 : 1,
                    }}
                    src={routePath}
                    scrolling="yes"
                    frameBorder="0"
                    onLoad={() => setFrameLoading(false)}
                  />
                  {loading && (
                    <LoadingComponent noDomain={props?.domain !== "error"} />
                  )}
                </Box>
              );
            },
          })}
        </>
      )}
    </Fragment>
  );
}

export { getTemplates };
