import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Box,
  Stack,
  Typography,
  Button,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import PersonRemoveRoundedIcon from "@mui/icons-material/PersonRemoveRounded";
import { theme } from "@zesty-io/material";

import bynderPreview from "../../../../../../public/images/bynder-preview.webp";
import bynderLogo from "../../../../../../public/images/bynder-logo.svg";
import {
  useCreateInstanceSettingsMutation,
  useGetInstanceSettingsQuery,
  useUpdateInstanceSettingMutation,
} from "../../../../../shell/services/instance";
import openBynder from "../../../../../utility/openBynder";

const closeBynderModal = () => {
  const shadowRoot = document.querySelector(
    "[data-test-id='CompactViewContainer'] div"
  )?.shadowRoot;

  if (!shadowRoot) {
    return;
  }

  const closeButton = shadowRoot.querySelector(
    "[data-testid='modal'] nav > button:last-of-type"
  ) as HTMLButtonElement | null;

  closeButton?.click();
};

// NOTE: cvrt is the bynder refresh token, determines if user is logged in or not
export const Bynder = () => {
  const { t } = useTranslation();
  const [isBynderSessionValid, setIsBynderSessionValid] = useState(false);
  const [bynderSessionUrl, setBynderSessionUrl] = useState("");
  const [createInstanceSetting] = useCreateInstanceSettingsMutation();
  const [updateInstanceSetting] = useUpdateInstanceSettingMutation();
  const { data: rawInstanceSettings } = useGetInstanceSettingsQuery();
  const [tokenInterval, setTokenInterval] = useState<
    NodeJS.Timeout | undefined
  >();
  const [portalUrlInterval, setPortalUrlInterval] = useState<
    NodeJS.Timeout | undefined
  >();

  const [testValue, setTestValue] = useState(1);

  const bynderPortalUrlSetting = rawInstanceSettings?.find(
    (setting) => setting.key === "bynder_portal_url"
  );
  const bynderTokenSetting = rawInstanceSettings?.find(
    (setting) => setting.key === "bynder_token"
  );

  const updateBynderPortalUrl = (url: string) => {
    if (bynderPortalUrlSetting) {
      updateInstanceSetting({
        ...bynderPortalUrlSetting,
        value: url,
      });
    } else {
      createInstanceSetting({
        category: "bynder",
        key: "bynder_portal_url",
        keyFriendly: "Bynder Portal URL",
        value: url,
        dataType: "text",
      });
    }

    localStorage.setItem("cvad", url);
  };

  const updateBynderToken = (token: string) => {
    if (bynderTokenSetting) {
      updateInstanceSetting({
        ...bynderTokenSetting,
        value: token,
      });
    } else {
      createInstanceSetting({
        category: "bynder",
        key: "bynder_token",
        keyFriendly: "Bynder Token",
        value: token,
        dataType: "text",
      });
    }

    if (token) {
      localStorage.setItem("cvrt", token);
    } else {
      localStorage.removeItem("cvrt");
    }
  };

  useEffect(() => {
    let bynderUrl = localStorage.getItem("cvad");

    setBynderSessionUrl(bynderUrl);

    // Poll bynder session details in case the user has logged in/out in bynder
    const bynderSessionInterval = setInterval(() => {
      bynderUrl = localStorage.getItem("cvad");

      if (bynderUrl === null && bynderPortalUrlSetting?.value) {
        localStorage.setItem("cvad", bynderPortalUrlSetting?.value);
        setBynderSessionUrl(bynderPortalUrlSetting?.value);
      } else if (bynderUrl && bynderUrl !== bynderPortalUrlSetting?.value) {
        updateBynderPortalUrl(bynderUrl);
        setBynderSessionUrl(bynderUrl);
      }
    }, 500);

    setPortalUrlInterval(bynderSessionInterval);

    return () => clearInterval(bynderSessionInterval);
  }, [bynderPortalUrlSetting]);

  useEffect(() => {
    let bynderToken = localStorage.getItem("cvrt");

    setIsBynderSessionValid(!!bynderToken);

    // Poll bynder session details in case the user has logged in/out in bynder
    const bynderSessionInterval = setInterval(() => {
      bynderToken = localStorage.getItem("cvrt");

      if (!!bynderToken) {
        // This makes sure the bynder modal is closed after the user logs in
        closeBynderModal();
      }

      setIsBynderSessionValid(!!bynderToken);

      if (bynderToken === null && bynderTokenSetting?.value) {
        localStorage.setItem("cvrt", bynderTokenSetting.value);
        setIsBynderSessionValid(!!bynderTokenSetting.value);
      } else if (bynderToken && bynderToken !== bynderTokenSetting?.value) {
        updateBynderToken(bynderToken);
        setIsBynderSessionValid(!!bynderToken);
      }
    }, 500);

    setTokenInterval(bynderSessionInterval);

    return () => clearInterval(bynderSessionInterval);
  }, [bynderTokenSetting]);

  const handleOpenBynder = () => {
    openBynder({
      url: bynderPortalUrlSetting?.value,
    });
  };

  return (
    <Stack height="100%" bgcolor="grey.50">
      <Box
        px={4}
        pt={4}
        pb={2}
        bgcolor="common.white"
        borderBottom="2px solid"
        borderColor="border"
      >
        <Typography variant="h3" fontWeight={700} color="text.primary">
          {t("settings.bynderIntegration")}
        </Typography>
      </Box>
      {isBynderSessionValid ? (
        <Box px={4} pt={2}>
          <Box component="img" src={bynderLogo} width={150} height={33} />
          <Box my={2}>
            <Typography fontWeight={700} variant="h5" color="text.primary">
              {t("settings.bynderConnectedPortal")}
            </Typography>
            <Typography fontWeight={600} variant="h5" color="primary.main">
              {bynderSessionUrl}
            </Typography>
          </Box>
          <Stack direction="row" gap={1}>
            <Button
              variant="outlined"
              onClick={() => {
                clearInterval(portalUrlInterval);
                clearInterval(tokenInterval);
                updateBynderPortalUrl("");
                updateBynderToken("");
                handleOpenBynder();
              }}
            >
              {t("settings.bynderChangePortal")}
            </Button>
            <Button
              startIcon={<PersonRemoveRoundedIcon />}
              color="error"
              variant="contained"
              onClick={() => {
                clearInterval(tokenInterval);
                updateBynderToken("");
              }}
            >
              {t("settings.bynderDisconnect")}
            </Button>
          </Stack>
        </Box>
      ) : (
        <Stack direction="row" gap={6} px={4} height="100%" alignItems="center">
          <Box>
            <Box
              component="img"
              src={bynderLogo}
              alt={t("settings.bynderLogoAlt")}
              width={150}
              height={33}
              mb={3}
            />
            <Typography
              variant="h4"
              fontWeight={700}
              color="text.primary"
              mb={1}
            >
              {t("settings.bynderAssetsHeading")}
            </Typography>
            <Typography variant="body2" color="text.secondary" mb={2}>
              {t("settings.bynderAssetsDescription")}
            </Typography>
            <Button
              variant="contained"
              size="small"
              onClick={handleOpenBynder}
              data-cy="BynderConnectButton"
            >
              {t("settings.bynderConnect")}
            </Button>
          </Box>
          <Box
            component="img"
            src={bynderPreview}
            alt={t("settings.bynderPreviewAlt")}
            sx={{
              height: 480,
              width: 768,
              borderRadius: 2,
            }}
          />
        </Stack>
      )}
    </Stack>
  );
};
