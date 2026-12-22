import { FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import {
  Typography,
  Box,
  TextField,
  InputAdornment,
  InputLabel,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Chip,
  Button,
  Tooltip,
  CircularProgress,
  Stack,
} from "@mui/material";
import CalendarTodayIcon from "@mui/icons-material/CalendarToday";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import {
  useUpdateFileAltTextMutation,
  useUpdateFileMutation,
  useDeleteFileMutation,
} from "../../../../../../shell/services/mediaManager";
import { fileExtension } from "../../utils/fileUtils";
import { notify } from "../../../../../../shell/store/notifications";
import { RenameFileModal } from "./RenameFileModal";
import { fileTypeToColor } from "../../utils/fileUtils";

import DriveFileRenameOutlineRoundedIcon from "@mui/icons-material/DriveFileRenameOutlineRounded";
import WidgetsRoundedIcon from "@mui/icons-material/WidgetsRounded";
import DriveFolderUploadRoundedIcon from "@mui/icons-material/DriveFolderUploadRounded";
import DeleteRoundedIcon from "@mui/icons-material/DeleteRounded";
import { FileReplace } from "@zesty-io/material";
import DeleteFileModal from "./DeleteFileModal";
import { MoveFileDialog } from "./MoveFileDialog";
import { formatLocalized } from "shell/i18n/dates";

export const MEDIA_TITLE_MAXLENGTH = 255;

type ApiErrorBody = { message?: string };

interface Props {
  id?: string;
  src?: string;
  filename?: string;
  groupId?: string;
  binId?: string;
  title?: string;
  user?: {
    email?: string;
    role?: string;
  };
  createdAt?: string;
  updatedAt?: string;
  handleCloseModal: () => void;
  setShowEdit: (show: boolean) => void;
  onOpenReplaceFileModal: () => void;
}

export const FileModalContent: FC<Props> = ({
  id,
  binId,
  src,
  filename,
  groupId,
  title,
  user,
  createdAt,
  updatedAt,
  handleCloseModal,
  setShowEdit,
  onOpenReplaceFileModal,
}) => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const [newTitle, setNewTitle] = useState(title);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isCopiedZuid, setIsCopiedZuid] = useState<boolean>(false);
  const [newFilename, setNewFilename] = useState<string>(
    filename.substring(0, filename.lastIndexOf(".")) || filename
  );
  const [showRenameFileModal, setShowRenameFileModal] =
    useState<boolean>(false);
  const [showSettingsDropdown, setShowSettingsDropdown] = useState(null);
  const [showMoveFileDialog, setShowMoveFileDialog] = useState(false);
  const openSettings = Boolean(showSettingsDropdown);

  const [deleteFile] = useDeleteFileMutation();
  const [
    updateFile,
    {
      reset: resetUpdate,
      isSuccess: isSuccessUpdate,
      isLoading: isLoadingUpdate,
    },
  ] = useUpdateFileMutation();
  const [
    updateFileAltTextMutation,
    {
      reset: resetUpdateAltText,
      isSuccess: isSuccessUpdateAltText,
      isLoading: isLoadingUpdateAltText,
    },
  ] = useUpdateFileAltTextMutation();
  const [showDeleteFileModal, setShowDeleteFileModal] =
    useState<boolean>(false);

  /**
   * @description Set initial values for the fields
   */
  // useEffect(() => {
  //   if (newTitle.current) {
  //     newTitle.current.value = title;
  //   }
  //   // if (fileExtension(filename) !== "No Extension") {
  //   //   setFileType(fileExtension(filename));
  //   // }
  // }, [title, filename]);

  /**
   * @description Used for copying the alttext's value
   */
  const handleCopyClick = (data: string, isZuid = false) => {
    navigator?.clipboard
      ?.writeText(data)
      .then(() => {
        if (isZuid) {
          setIsCopiedZuid(true);
        } else {
          setIsCopied(true);
        }
        setTimeout(() => {
          if (isZuid) {
            setIsCopiedZuid(false);
          } else {
            setIsCopied(false);
          }
        }, 1500);
      })
      .catch((err) => {
        console.error(err);
      });
  };

  /**
   * @description Used to call api everytime the filename and alttext is updated
   */
  const handleUpdateMutation = async (
    renamedFilename?: string,
    isAltTextUpdate?: boolean,
    newGroupId = groupId
  ) => {
    // construct file type
    let constructedFileType = "";
    if (fileExtension(filename))
      constructedFileType = `.${fileExtension(filename)}`;

    let request;
    if (isAltTextUpdate) {
      request = updateFileAltTextMutation({
        id,
        body: {
          group_id: newGroupId,
          title: newTitle,
          filename:
            `${renamedFilename}${constructedFileType}` ||
            `${newFilename}${constructedFileType}`,
        },
      });
    } else {
      request = updateFile({
        id,
        previousGroupId: groupId,
        body: {
          group_id: newGroupId,
          title: newTitle,
          filename:
            `${renamedFilename}${constructedFileType}` ||
            `${newFilename}${constructedFileType}`,
        },
      });
    }

    const res = await request;

    if ("error" in res) {
      const errorBody =
        "data" in res.error ? (res.error.data as ApiErrorBody) : undefined;

      if (!isAltTextUpdate) {
        // Rename modal sets newFilename optimistically; revert so later saves don't send it
        setNewFilename(
          filename.substring(0, filename.lastIndexOf(".")) || filename
        );
      }

      dispatch(
        notify({
          kind: "error",
          message: errorBody?.message || t("media.fileUpdateFailed"),
        })
      );
    }
  };

  const onDeleteFile = async () => {
    await deleteFile({
      id,
      body: {
        group_id: groupId,
      },
    }).unwrap();
    handleCloseModal();
  };

  useEffect(() => {
    setNewTitle(title);
    setNewFilename(
      filename.substring(0, filename.lastIndexOf(".")) || filename
    );
  }, [title, filename]);

  return (
    <Box>
      {/* Delete File Modal */}
      {showDeleteFileModal && (
        <DeleteFileModal
          onDeleteFile={onDeleteFile}
          filename={filename}
          onClose={() => setShowDeleteFileModal(false)}
        />
      )}

      {/* Rename File Modal */}
      {showRenameFileModal && (
        <RenameFileModal
          src={src}
          handleUpdateMutation={handleUpdateMutation}
          onSetNewFilename={setNewFilename}
          onClose={() => setShowRenameFileModal(false)}
          newFilename={newFilename}
          isSuccessUpdate={isSuccessUpdate}
          isLoadingUpdate={isLoadingUpdate}
          resetUpdate={resetUpdate}
          extension={fileExtension(filename)}
        />
      )}

      {showMoveFileDialog && (
        <MoveFileDialog
          handleGroupChange={(newGroupId: string) => {
            handleUpdateMutation(newFilename, false, newGroupId);
            setShowMoveFileDialog(false);
            handleCloseModal();
          }}
          binId={binId}
          onClose={() => {
            setShowMoveFileDialog(false);
          }}
        />
      )}

      {/* Content Header */}
      <Stack
        direction="row"
        p={2.5}
        borderBottom={1}
        borderColor="border"
        justifyContent="space-between"
        alignItems="flex-start"
      >
        <Stack gap={1}>
          <Tooltip title={newFilename} placement="bottom-start">
            <Box
              sx={{
                width: "235px",
              }}
            >
              <Typography variant="body1" fontWeight={700} noWrap>
                {newFilename}
              </Typography>
            </Box>
          </Tooltip>
          <Chip
            label={fileExtension(filename) || "No Extension"}
            sx={{
              textTransform: "uppercase",
              backgroundColor: `${fileTypeToColor(
                fileExtension(filename)
              )}.100`,
              color: `${fileTypeToColor(fileExtension(filename))}.600`,
              width: "fit-content",
            }}
            size="small"
          />
        </Stack>
        <Box sx={{ display: "flex", flexDirection: "row" }}>
          <Tooltip placement="bottom-start" title={t("common.more")}>
            <IconButton
              data-cy="file-modal-settings-btn"
              onClick={(evt) => setShowSettingsDropdown(evt.currentTarget)}
              aria-controls={openSettings ? "settingsMenu" : undefined}
              aria-haspopup="true"
              aria-label={t("media.fileModalContentOpenSettingsAria")}
              aria-expanded={openSettings ? "true" : undefined}
              size="small"
            >
              <MoreHorizRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip
            placement="bottom-start"
            title={t("media.fileModalContentRenameTooltip")}
          >
            <IconButton
              size="small"
              onClick={() => setShowRenameFileModal(true)}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip
            placement="bottom-start"
            title={t("media.fileModalContentReplaceTooltip")}
          >
            <IconButton
              size="small"
              aria-label={t("media.fileModalContentReplaceAria")}
              data-cy="replace-file-btn"
              onClick={onOpenReplaceFileModal}
            >
              <FileReplace fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip
            placement="bottom-start"
            title={t("media.fileModalContentDeleteTooltip")}
          >
            <IconButton
              data-cy="file-modal-delete-btn"
              size="small"
              aria-label={t("media.fileModalContentDeleteAria")}
              onClick={() => setShowDeleteFileModal(true)}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip
            placement="bottom-start"
            title={t("media.fileModalContentCloseTooltip")}
          >
            <IconButton
              data-cy="file-modal-close-btn"
              size="small"
              onClick={() => handleCloseModal()}
              aria-label={t("media.fileModalContentCloseAria")}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          {/* Settings Dropdown Menu */}
          <Menu
            id="settingsMenu"
            anchorEl={showSettingsDropdown}
            open={Boolean(showSettingsDropdown)}
            onClose={() => setShowSettingsDropdown(null)}
            anchorOrigin={{
              vertical: "bottom",
              horizontal: "left",
            }}
            transformOrigin={{
              vertical: "top",
              horizontal: "left",
            }}
          >
            <MenuItem
              data-cy="file-modal-rename-menu-item"
              onClick={() => {
                setShowRenameFileModal(true);
                setShowSettingsDropdown(null);
              }}
            >
              <ListItemIcon>
                <DriveFileRenameOutlineRoundedIcon />
              </ListItemIcon>
              <ListItemText>
                {t("media.fileModalContentRenameMenuItem")}
              </ListItemText>
            </MenuItem>
            <MenuItem onClick={() => handleCopyClick(id, true)}>
              <ListItemIcon>
                {isCopied ? <CheckIcon /> : <WidgetsRoundedIcon />}
              </ListItemIcon>
              <ListItemText>{t("media.fileModalContentCopyZuid")}</ListItemText>
            </MenuItem>
            <MenuItem onClick={() => setShowMoveFileDialog(true)}>
              <ListItemIcon>
                <DriveFolderUploadRoundedIcon />
              </ListItemIcon>
              <ListItemText>{t("media.fileModalContentMoveTo")}</ListItemText>
            </MenuItem>
            <MenuItem onClick={() => setShowDeleteFileModal(true)}>
              <ListItemIcon>
                <DeleteRoundedIcon />
              </ListItemIcon>
              <ListItemText>{t("common.delete")}</ListItemText>
            </MenuItem>
          </Menu>
        </Box>
      </Stack>

      {/* Content Form */}
      <Box sx={{ px: 2.5 }}>
        <Box sx={{ mt: 2 }}>
          <InputLabel>{t("media.fileModalContentTitleLabel")}</InputLabel>
          <InputLabel sx={{ color: "text.secondary" }}>
            {t("media.fileModalContentTitleHelper")}
          </InputLabel>
          <TextField
            data-cy="file-modal-title-field"
            placeholder={t("media.fileModalContentTitlePlaceholder")}
            aria-label={t("media.fileModalContentTitleAria")}
            value={newTitle}
            onChange={(event) => {
              if (event.target.value.length > MEDIA_TITLE_MAXLENGTH) {
                return;
              }

              setNewTitle(event.target.value);
            }}
            multiline
            rows={3}
            fullWidth
          />
          <Typography
            variant="body2"
            color="text.disabled"
            textAlign="right"
            mt={0.5}
          >
            {newTitle?.length ?? 0} / {MEDIA_TITLE_MAXLENGTH}
          </Typography>
          {newTitle !== title && (
            <Button
              data-cy="file-modal-save-title-btn"
              disabled={isLoadingUpdateAltText}
              size="small"
              sx={{ mt: 1 }}
              variant="contained"
              aria-label={t("media.fileModalContentSaveTitleAria")}
              onClick={() => handleUpdateMutation(newFilename, true)}
            >
              {isLoadingUpdateAltText ? (
                <CircularProgress size="24px" color="inherit" />
              ) : (
                t("common.save")
              )}
            </Button>
          )}
        </Box>
        <Box sx={{ mt: 3 }}>
          <InputLabel>{t("media.fileModalContentFileUrlLabel")}</InputLabel>
          <TextField
            data-cy="file-url-field"
            fullWidth
            value={src}
            InputProps={{
              readOnly: true,
              endAdornment: (
                <InputAdornment position="end">
                  {isCopied ? (
                    <CheckIcon />
                  ) : (
                    <IconButton
                      onClick={() => handleCopyClick(src)}
                      data-cy="copy-file-url-btn"
                    >
                      <ContentCopyIcon />
                    </IconButton>
                  )}
                </InputAdornment>
              ),
            }}
          />
        </Box>
        {["jpg", "jpeg", "png", "webp", "avif"].includes(
          fileExtension(filename)
        ) && (
          <Button
            sx={{ mt: 1.5 }}
            onClick={() => setShowEdit(true)}
            startIcon={<EditIcon color="action" />}
            color="inherit"
            variant="contained"
          >
            {t("media.fileModalContentLaunchOtfEditor")}
          </Button>
        )}
        {/* {user?.email && (
          <Box sx={{ mt: 3 }}>
            <Typography color="text.secondary" variant="body3">
              UPLOADED BY
            </Typography>
            <Box sx={{ display: "flex", mt: 1 }}>
              <Avatar
                sx={{ bgcolor: "grey.300", width: 40, height: 40 }}
                alt={user?.email || ""}
                src={`https://www.gravatar.com/avatar/${MD5(
                  user?.email || ""
                )}.jpg?s=40`}
              ></Avatar>
              <Box sx={{ pl: 2 }}>
                <Typography>{user?.email}</Typography>
                <Typography sx={{ color: "text.secondary" }}>
                  {user?.role}
                </Typography>
              </Box>
            </Box>
          </Box>
        )} */}
        <Box sx={{ mt: 3 }}>
          <InputLabel>{t("media.fileModalContentZuidLabel")}</InputLabel>
          <TextField
            fullWidth
            value={id}
            data-cy="zuid-textfield"
            InputProps={{
              readOnly: true,
              endAdornment: (
                <InputAdornment position="end">
                  {isCopiedZuid ? (
                    <CheckIcon />
                  ) : (
                    <IconButton
                      onClick={() => handleCopyClick(id, true)}
                      data-cy="copy-zuid-btn"
                    >
                      <ContentCopyIcon />
                    </IconButton>
                  )}
                </InputAdornment>
              ),
            }}
          />
        </Box>
        <Box sx={{ mt: 3 }}>
          <Typography variant="body2">
            {t("media.fileModalContentUploadedOn")}
          </Typography>
          <Box sx={{ display: "flex", mt: 1 }}>
            <Box
              sx={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <CalendarTodayIcon sx={{ color: "action.active" }} />
            </Box>
            <Box sx={{ pl: 2 }}>
              <Typography variant="body2">
                {createdAt && formatLocalized(new Date(createdAt), "PPP")}
              </Typography>
              <Typography variant="body2" sx={{ color: "text.secondary" }}>
                {createdAt && (
                  <>
                    {formatLocalized(new Date(createdAt), "EEE, h:mm a")}{" "}
                    {new Date(createdAt)
                      .toLocaleTimeString("en-US", {
                        timeZoneName: "short",
                      })
                      .split(" ")
                      .pop()}
                  </>
                )}
              </Typography>
            </Box>
          </Box>
        </Box>
        {!!updatedAt && (
          <Box sx={{ mt: 3 }}>
            <Typography variant="body2">
              {t("media.fileModalContentUpdatedOn")}
            </Typography>
            <Box sx={{ display: "flex", mt: 1 }}>
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <CalendarTodayIcon sx={{ color: "action.active" }} />
              </Box>
              <Box sx={{ pl: 2 }}>
                <Typography variant="body2">
                  {updatedAt && formatLocalized(new Date(updatedAt), "PPP")}
                </Typography>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  {updatedAt && (
                    <>
                      {formatLocalized(new Date(updatedAt), "EEE, h:mm a")}{" "}
                      {new Date(updatedAt)
                        .toLocaleTimeString("en-US", {
                          timeZoneName: "short",
                        })
                        .split(" ")
                        .pop()}
                    </>
                  )}
                </Typography>
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
};
