import { alpha } from "@mui/material/styles";
import { theme } from "@zesty-io/material";
import { memo, Fragment } from "react";
import {
  Card,
  CardHeader,
  CardContent,
  List,
  ListItem,
  Skeleton,
  Stack,
} from "@mui/material";

import { PreviewUrl } from "./PreviewUrl";
import { LiveUrl } from "./LiveUrl";
import { InstantUrl } from "./InstantUrl";

import { useTranslation } from "react-i18next";

export const ContentLinks = memo(function ContentLinks(props) {
  const { t } = useTranslation();
  return (
    <Fragment>
      <Card sx={{ mb: 3, backgroundColor: "transparent" }} elevation={0}>
        <CardHeader
          sx={{
            p: 0,
            backgroundColor: "transparent",
            color: alpha(theme.palette.text.primary, 0.4),
            borderBottom: 1,
            borderColor: "grey.200",
          }}
          titleTypographyProps={{
            variant: "overline",
            sx: {
              fontWeight: 400,
              color: "text.primary",
              textTransform: "uppercase",
            },
          }}
          title={t("content.itemEditLinksTitle")}
        ></CardHeader>
        <CardContent
          sx={{
            p: 0,
            pt: 2,
            "&:last-child": {
              pb: 0,
            },
          }}
        >
          {props.isLoadingItem ? (
            <Stack gap={1.5}>
              {[...Array(2)].map((_, index) => (
                <Stack
                  key={index}
                  direction="row"
                  justifyContent="space-between"
                >
                  <Skeleton variant="rounded" width={192} height={20} />
                  <Skeleton variant="rounded" width={60} height={20} />
                </Stack>
              ))}
            </Stack>
          ) : (
            <List
              sx={{
                p: 0,
                "& li": { mb: 0.5 },
                // `&&` so this beats FontAwesome's `.svg-inline--fa.fa-w-N` width
                "&& li svg": { width: 16 },
              }}
            >
              {props.item?.web?.path && (
                <Fragment>
                  <ListItem
                    sx={{
                      fontSize: "14px",
                      p: 0,
                      m: 0,
                    }}
                  >
                    <LiveUrl item={props.item} />
                  </ListItem>
                  <ListItem
                    sx={{
                      fontSize: "14px",
                      p: 0,
                      m: 0,
                    }}
                  >
                    <PreviewUrl item={props.item} />
                  </ListItem>
                </Fragment>
              )}

              <InstantUrl item={props.item} />
            </List>
          )}
        </CardContent>
      </Card>
    </Fragment>
  );
});
