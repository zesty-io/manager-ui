import { ReactNode } from "react";
import MenuRounded from "@mui/icons-material/MenuRounded";
import ViewInArRounded from "@mui/icons-material/ViewInArRounded";
import { Box, Tab, Tabs } from "@mui/material";
import { useTranslation } from "react-i18next";

export type StudioLeftPaneTab = "layers" | "blocks";

type StudioLeftPaneProps = {
  // Without Blocks there is nothing to switch to, so no tab bar either.
  showBlocksTab: boolean;
  tab: StudioLeftPaneTab;
  onTabChange: (tab: StudioLeftPaneTab) => void;
  layers: ReactNode;
  blocks: ReactNode;
};

// The left pane: Layers, and Blocks beside it when blocks can be inserted.
// The tab bar sits outside the Layers panel, which goes inert while a preview
// is showing.
export const StudioLeftPane = ({
  showBlocksTab,
  tab,
  onTabChange,
  layers,
  blocks,
}: StudioLeftPaneProps) => {
  const { t } = useTranslation();
  if (!showBlocksTab) return <>{layers}</>;

  return (
    <Box
      width="100%"
      height="100%"
      display="flex"
      flexDirection="column"
      boxShadow={2}
      zIndex={1}
      sx={{ bgcolor: "background.paper" }}
    >
      <Tabs
        value={tab}
        onChange={(_evt, value: StudioLeftPaneTab) => onTabChange(value)}
        variant="fullWidth"
        sx={{
          minHeight: 40,
          borderBottom: (theme) => `1px solid ${theme.palette.border}`,
          "& .MuiTabs-indicator": { bgcolor: "primary.main" },
          "& .MuiTab-root": { minHeight: 40, minWidth: 0, px: 1 },
          // Figma "Layers Blocks": the active tab's text keeps its colour and
          // gets heavier; only the indicator is orange.
          "& .MuiTab-root.Mui-selected": { fontWeight: 600 },
        }}
      >
        <Tab
          data-cy="StudioLeftPaneTab-layers"
          value="layers"
          icon={<MenuRounded fontSize="small" />}
          iconPosition="start"
          label={t("content.studioLayersPanelTitle")}
          disableRipple
        />
        <Tab
          data-cy="StudioLeftPaneTab-blocks"
          value="blocks"
          icon={<ViewInArRounded fontSize="small" />}
          iconPosition="start"
          label={t("content.studioBlocksPanelTitle")}
          disableRipple
        />
      </Tabs>
      <Box flex={1} minHeight={0} display="flex" flexDirection="column">
        {tab === "blocks" ? blocks : layers}
      </Box>
    </Box>
  );
};
