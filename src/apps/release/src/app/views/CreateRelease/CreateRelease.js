import { useState } from "react";
import { useDispatch } from "react-redux";
import { useHistory } from "react-router";
import { useTranslation } from "react-i18next";

import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import AddIcon from "@mui/icons-material/Add";
import { Box } from "@mui/material";

import { FieldTypeText } from "@zesty-io/material";

import { createRelease, fetchReleases } from "shell/store/releases";
import { notify } from "shell/store/notifications";
import { isRequestFailed, notifyFailure } from "utility/request";

export function CreateRelease({ isContentSubpage }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const history = useHistory();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleCreate = () => {
    if (!name.trim()) {
      setError(t("release.errorMissingReleaseName"));
      return;
    }

    setError("");
    setLoading(true);
    dispatch(
      createRelease({
        name: name.trim(),
        description,
      })
    )
      .then((res) => {
        if (!isRequestFailed(res)) {
          dispatch(
            notify({
              kind: "success",
              message: t("release.createdRelease", { name: res.data.name }),
            })
          );
          dispatch(fetchReleases(res.data.ZUID))
            .then(() => {
              history.push(
                isContentSubpage
                  ? `/content/releases/${res.data.ZUID}`
                  : `/release/${res.data.ZUID}`
              );
            })
            .finally(() => setLoading(false));
        } else {
          setError(res.error);
          notifyFailure(dispatch, res, t("release.failedCreatingRelease"));
        }
      })
      .finally(() => {
        setLoading(false);
      });
  };

  return (
    <Box
      sx={{
        typography: "body2",
        lineHeight: "24px",
        letterSpacing: 0,
        height: "calc(100vh - 225px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div>
        <FieldTypeText
          data-cy="release-name"
          label={t("release.fieldReleaseName")}
          name="name"
          maxLength={50}
          value={name}
          onChange={(evt) => setName(evt.target.value)}
          required
          error={!!error}
          helperText={error}
          slotProps={{ formHelperText: { "data-cy": "release-name-error" } }}
        />
        <FieldTypeText
          data-cy="release-desc"
          label={t("release.fieldReleaseDescription")}
          name="description"
          // TODO should this even really be a text area if the maxlen is 150?
          maxLength={150}
          value={description}
          onChange={(evt) => setDescription(evt.target.value)}
          multiline
          rows={6}
        />

        <Button
          variant="contained"
          data-cy="release-createBtn"
          disabled={loading}
          sx={{ mt: 4 }}
          kind="save"
          size="large"
          onClick={handleCreate}
          startIcon={loading ? <CircularProgress size="20px" /> : <AddIcon />}
        >
          {t("release.createReleaseButton")}
        </Button>
      </div>
    </Box>
  );
}
