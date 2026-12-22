import {
  useEffect,
  useMemo,
  useState,
  useRef,
  useContext,
  useCallback,
} from "react";
import { notifyIfResponseFailed } from "utility/requestResult";
import { useDispatch, useSelector, useStore } from "react-redux";
import { useTranslation } from "react-i18next";
import useIsMounted from "ismounted";
import { useHistory, useParams } from "react-router-dom";
import isEmpty from "lodash/isEmpty";
import { createSelector } from "@reduxjs/toolkit";
import { cloneDeep, has } from "lodash";

import { Box, Stack, Button } from "@mui/material";
import { theme, Brain } from "@zesty-io/material";

import { WithLoader } from "shell/components/legacy/WithLoader";
import { NotFound } from "../../../../../../shell/components/NotFound";
import { Header } from "./Header";
import { Editor } from "../../components/Editor";
import { fetchFields } from "../../../../../../shell/store/fields";
import {
  createItem,
  generateItem,
  fetchItem,
  fetchItemPublishing,
} from "../../../../../../shell/store/content";
import { notify } from "../../../../../../shell/store/notifications";
import {
  AppState,
  CreateItemResult,
} from "../../../../../../shell/store/types";
import {
  useCreateItemPublishingMutation,
  useGetContentItemQuery,
  useGetContentModelFieldsQuery,
  useGetContentModelQuery,
  useGetWorkflowStatusLabelsQuery,
} from "../../../../../../shell/services/instance";
import { Error } from "../../components/Editor/Field/FieldShell";
import {
  ContentItemWithDirtyAndPublishing,
  ContentModelField,
} from "../../../../../../shell/services/types";
import { SchedulePublish } from "../../../../../../shell/components/SchedulePublish";
import { Meta } from "../ItemEdit/Meta";
import { SocialMediaPreview } from "../ItemEdit/Meta/SocialMediaPreview";
import { FieldError } from "../../components/Editor/FieldError";
import { hasFieldErrors } from "../../components/Editor/Field/hasFieldErrors";
import { AIGeneratorProvider } from "../../../../../../shell/components/withAi/AIGeneratorProvider";
import { useParams as useQueryParams } from "../../../../../../shell/hooks/useParams";
import { flushAllDebouncedInputs } from "../../../../../../shell/hooks/useDebouncedInput";
import { CreateContentItemDialogContext } from "../../../../../../shell/contexts/CreateContentItemDialogProvider";
import * as amplitude from "@amplitude/analytics-browser";
import {
  PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS,
  SCHEDULE_PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS,
} from "../../../../../../amplitude-events";

export type ActionAfterSave =
  | ""
  | "addNew"
  | "publishNow"
  | "schedulePublish"
  | "publishAddNew"
  | "schedulePublishAddNew";

export const selectSortedModelFields = createSelector(
  (state: any) => state.fields,
  (_: any, modelZUID: string) => modelZUID,
  (fields, modelZUID) =>
    Object.keys(fields)
      .filter((fieldZUID) => fields[fieldZUID].contentModelZUID === modelZUID)
      .map((fieldZUID) => fields[fieldZUID])
      .sort((a, b) => a.sort - b.sort)
);

type FieldErrors = {
  [key: string]: Error;
};

export const ItemCreate = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const isMounted = useIsMounted();
  const dispatch = useDispatch();
  const [_, __, ___, setNewlyCreatedItemZUID] = useContext(
    CreateContentItemDialogContext
  );
  const [queryParams] = useQueryParams();
  const isRenderedAsDialog = queryParams.get("isDialog") === "true";
  const { modelZUID } = useParams<{ modelZUID: string }>();
  const itemZUID = `new:${modelZUID}`;
  const model = useSelector((state: AppState) => state.models[modelZUID]);
  const item = useSelector((state: AppState) => state.content[itemZUID]);
  const store = useStore<AppState>();
  const instance = useSelector((state: AppState) => state.instance);
  const content = useSelector((state: AppState) => state.content);
  const fields = useSelector((state) =>
    selectSortedModelFields(state, modelZUID)
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState();
  const [newItemZUID, setNewItemZUID] = useState<string>();
  const [isScheduleDialogOpen, setIsScheduleDialogOpen] = useState(false);
  const [willRedirect, setWillRedirect] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // Updated synchronously, so save() sees errors raised by its own flush
  const fieldErrorsRef = useRef<FieldErrors>({});
  const updateFieldErrors = (errors: FieldErrors) => {
    fieldErrorsRef.current = errors;
    setFieldErrors(errors);
  };
  const [saveClicked, setSaveClicked] = useState(false);
  // const [hasSEOErrors, setHasSEOErrors] = useState(false);
  const [SEOErrors, setSEOErrors] = useState<FieldErrors>({});
  const metaRef = useRef(null);
  const fieldErrorRef = useRef(null);

  const [
    createPublishing,
    { isLoading: isPublishing, isSuccess: isPublished, data: publishedItem },
  ] = useCreateItemPublishingMutation();
  const { data: newItemData, isLoading: isLoadingNewItem } =
    useGetContentItemQuery(newItemZUID, {
      skip: !newItemZUID,
    });

  const {
    isSuccess: isSuccessNewModelFields,
    isLoading: isFetchingNewModelFields,
  } = useGetContentModelFieldsQuery({ modelZUID });
  // Meta reads the model from this query and validates against its type, so
  // wait for it; an error falls through so the existing fallbacks still show
  const { currentData: rtkModel, isError: isRtkModelError } =
    useGetContentModelQuery(modelZUID, { skip: !modelZUID });
  const isRtkModelSettled = !!rtkModel || isRtkModelError;
  const { data: statusLabels } = useGetWorkflowStatusLabelsQuery();
  const hasAllowPublishLabel = statusLabels?.some(
    (label) => label.allowPublish
  );

  // on mount and update modelZUID, load item fields
  useEffect(() => {
    loadItemFields(modelZUID);
  }, [modelZUID]);

  // if item doesn't exist, generate a new one
  useEffect(() => {
    if (isEmpty(item) && !saving) {
      const initialData = fields?.reduce((accu, curr) => {
        if (!curr.deletedAt) {
          accu[curr.name] = null;
        }
        return accu;
      }, {});

      dispatch(generateItem(modelZUID, initialData));
    }
  }, [modelZUID, item, saving]);

  // Redirect to the item once published
  useEffect(() => {
    if (!isPublishing && isPublished) {
      // console.log("will it redirect?", redirect);
      if (willRedirect) {
        handleRedirect(publishedItem?.data?.itemZUID);
      }
    }
  }, [isPublishing, isPublished, publishedItem, willRedirect]);

  const hasErrors = useMemo(() => {
    const hasErrors = Object.values(fieldErrors)
      ?.map((error) => {
        return Object.values(error) ?? [];
      })
      ?.flat()
      .some((error) => !!error);

    if (!hasErrors) {
      setSaveClicked(false);
    }

    return hasErrors;
  }, [fieldErrors]);

  const hasSEOErrors = useMemo(() => {
    const hasErrors = Object.values(SEOErrors)
      ?.map((error) => {
        return Object.values(error) ?? [];
      })
      ?.flat()
      .some((error) => !!error);

    return hasErrors;
  }, [SEOErrors]);

  const activeFields = useMemo(() => {
    if (fields?.length) {
      return fields.filter(
        (field) => !field.deletedAt && !["og_image"].includes(field.name)
      );
    }

    return [];
  }, [fields]);

  const loadItemFields = async (modelZUID: string) => {
    setLoading(true);
    try {
      await dispatch(fetchFields(modelZUID));
    } catch (err) {
      console.error("ItemCreate:load:error", err);
      throw err;
    } finally {
      if (isMounted.current) {
        setLoading(false);
      }
    }
  };

  const save = useCallback(
    async (action: ActionAfterSave) => {
      // Land debounced field values before validating and saving
      flushAllDebouncedInputs();
      const item = store.getState().content[itemZUID];
      setSaveClicked(true);

      const validationErrors = metaRef.current?.validateMetaFields?.();

      if (hasFieldErrors(fieldErrorsRef.current) || validationErrors) {
        fieldErrorRef.current?.scrollToErrors?.();
        return;
      }

      setSaving(true);

      try {
        const res = (await dispatch(
          createItem({
            modelZUID,
            itemZUID,
            skipPathPartValidation:
              model?.type === "dataset" || model?.type === "block",
          })
        )) as unknown as CreateItemResult;
        if (res.ok === false) {
          if (res.kind === "validation") {
            const missingRequiredFieldNames: string[] | undefined =
              res.fields.missingRequired?.reduce(
                (acc: string[], curr: ContentModelField) => {
                  acc = [curr.name, ...acc];
                  return acc;
                },
                []
              );

            const errors = cloneDeep(fieldErrorsRef.current);

            if (missingRequiredFieldNames?.length) {
              missingRequiredFieldNames?.forEach((fieldName) => {
                errors[fieldName] = {
                  ...(errors[fieldName] ?? {}),
                  MISSING_REQUIRED: true,
                };
              });

              dispatch(
                notify({
                  message: t("content.itemEditMissingRequiredData"),
                  kind: "error",
                })
              );
            }

            // Map min length validation errors
            if (res.fields.lackingCharLength?.length) {
              res.fields.lackingCharLength?.forEach(
                (field: ContentModelField) => {
                  errors[field.name] = {
                    ...(errors[field.name] ?? {}),
                    LACKING_MINLENGTH: field.settings?.minCharLimit,
                  };
                }
              );
            }

            if (res.fields.regexPatternMismatch?.length) {
              res.fields.regexPatternMismatch?.forEach(
                (field: ContentModelField) => {
                  errors[field.name] = {
                    ...(errors[field.name] ?? {}),
                    REGEX_PATTERN_MISMATCH:
                      field.settings?.regexMatchErrorMessage,
                  };
                }
              );
            }

            if (res.fields.regexRestrictPatternMatch?.length) {
              res.fields.regexRestrictPatternMatch?.forEach(
                (field: ContentModelField) => {
                  errors[field.name] = {
                    ...(errors[field.name] ?? {}),
                    REGEX_RESTRICT_PATTERN_MATCH:
                      field.settings?.regexRestrictErrorMessage,
                  };
                }
              );
            }

            if (res.fields.invalidRange?.length) {
              res.fields.invalidRange?.forEach((field: ContentModelField) => {
                errors[field.name] = {
                  ...(errors[field.name] ?? {}),
                  INVALID_RANGE: t("content.valueMustBeBetween", {
                    min: field.settings?.minValue,
                    max: field.settings?.maxValue,
                  }),
                };
              });
            }

            if (res.fields.invalidBlockVariantValue?.length) {
              res.fields.invalidBlockVariantValue?.forEach(
                (field: ContentModelField) => {
                  errors[field.name] = {
                    ...(errors[field.name] ?? {}),
                    INVALID_BLOCK_VARIANT: true,
                  };
                }
              );
            }

            updateFieldErrors(errors);

            // scroll to required field
            fieldErrorRef.current?.scrollToErrors?.();
          } else {
            // Handles backend validation error for when the data is too long
            if (res.error?.toLowerCase()?.includes("data too long")) {
              const dataLongErrorMatch = res.error?.match(/'([^']*)'/);

              if (dataLongErrorMatch?.[1]) {
                const fieldName = dataLongErrorMatch[1];
                const errors = cloneDeep(fieldErrorsRef.current);
                const oneToManyFieldNames = activeFields?.reduce(
                  (names, currItem) => {
                    if (currItem?.datatype === "one_to_many") {
                      return [...names, currItem?.name];
                    }

                    return names;
                  },
                  []
                );

                errors[fieldName] = {
                  ...(errors[fieldName] ?? {}),
                  CUSTOM_ERROR: oneToManyFieldNames?.includes(fieldName)
                    ? t("content.itemEditCannotSaveTooManySelected")
                    : t("content.itemEditCannotSaveValueTooLong"),
                };

                updateFieldErrors(errors);
              }
            }

            dispatch(
              notify({
                message: t("content.itemCreateCannotSaveError", {
                  error: res.error,
                }),
                kind: "error",
              })
            );
          }
        } else if (res.data && res.data.ZUID) {
          // fetch item we just saved
          notifyIfResponseFailed(
            dispatch,
            await dispatch(fetchItem(modelZUID, res.data.ZUID))
          );

          setNewItemZUID(res.data.ZUID);
          updateFieldErrors({});

          switch (action) {
            case "addNew":
              // Do nothing, just stay on the same page
              break;

            case "publishNow":
              if (hasAllowPublishLabel) {
                // New items will by default have no workflow labels, therefore as long as there's a workflow label
                // that is used to allow publish permissions, new content items should never be allowed to be published
                // from the create new content item page
                dispatch(
                  notify({
                    message: t("content.itemEditCannotPublishStatus", {
                      title: item.web.metaTitle,
                    }),
                    kind: "error",
                  })
                );
                amplitude.track(PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS);
                history.push(
                  `/${
                    model?.type === "block" ? "blocks" : "content"
                  }/${modelZUID}/${res.data.ZUID}`
                );
              } else {
                // Make an api call to publish now
                handlePublish(res.data.ZUID);
                setWillRedirect(true);
              }
              break;

            case "schedulePublish":
              if (hasAllowPublishLabel) {
                // New items will by default have no workflow labels, therefore as long as there's a workflow label
                // that is used to allow publish permissions, new content items should never be allowed to be published
                // from the create new content item page
                dispatch(
                  notify({
                    message: t("content.itemEditCannotPublishStatus", {
                      title: item.web.metaTitle,
                    }),
                    kind: "error",
                  })
                );
                amplitude.track(
                  SCHEDULE_PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS
                );
                history.push(
                  `/${
                    model?.type === "block" ? "blocks" : "content"
                  }/${modelZUID}/${res.data.ZUID}`
                );
              } else {
                // Open schedule publish flyout and redirect to item once done
                setIsScheduleDialogOpen(true);
                setWillRedirect(true);
              }
              break;

            case "publishAddNew":
              if (hasAllowPublishLabel) {
                // New items will by default have no workflow labels, therefore as long as there's a workflow label
                // that is used to allow publish permissions, new content items should never be allowed to be published
                // from the create new content item page
                dispatch(
                  notify({
                    message: t("content.itemEditCannotPublishStatus", {
                      title: item.web.metaTitle,
                    }),
                    kind: "error",
                  })
                );
                amplitude.track(PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS);
              } else {
                // Publish but stay on page
                handlePublish(res.data.ZUID);
                setWillRedirect(false);
              }
              break;

            case "schedulePublishAddNew":
              if (hasAllowPublishLabel) {
                // New items will by default have no workflow labels, therefore as long as there's a workflow label
                // that is used to allow publish permissions, new content items should never be allowed to be published
                // from the create new content item page
                dispatch(
                  notify({
                    message: t("content.itemEditCannotPublishStatus", {
                      title: item.web.metaTitle,
                    }),
                    kind: "error",
                  })
                );
                amplitude.track(
                  SCHEDULE_PUBLISH_ATTEMPT_WITHOUT_ALLOW_PUBLISH_STATUS
                );
              } else {
                // Open schedule publish flyout but stay on page once done
                setIsScheduleDialogOpen(true);
                setWillRedirect(false);
              }
              break;

            default:
              // Redirect to new item
              handleRedirect(res.data.ZUID);
              break;
          }

          dispatch(
            notify({
              message: t("content.itemCreateCreatedItem", {
                name: item.web.metaLinkText || item.web.metaTitle,
              }),
              kind: "success",
            })
          );
        } else {
          dispatch(
            notify({
              message: t("content.itemCreateUnknownIssue"),
              kind: "warn",
            })
          );
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (isMounted.current) {
          setSaving(false);
        }
      }
    },
    [itemZUID, fieldErrors, hasErrors, hasSEOErrors, location.pathname, t]
  );

  const handlePublish = async (newItemZUID: string) => {
    createPublishing({
      modelZUID,
      itemZUID: newItemZUID,
      body: {
        version: 1, // This is always going to be v1 since these are all newly-created items
        publishAt: "now",
        unpublishAt: "never",
      },
    }).then(() => {
      // Retain non rtk-query fetch of item publishing for legacy code
      dispatch(fetchItemPublishing(modelZUID, newItemZUID));
    });
  };

  const handleRedirect = (itemZUID: string) => {
    if (isRenderedAsDialog) {
      setNewlyCreatedItemZUID(itemZUID);
    } else {
      history.push(
        `/${
          model?.type === "block" ? "blocks" : "content"
        }/${modelZUID}/${itemZUID}`
      );
    }
  };

  if (!loading && !model) {
    return (
      <NotFound message={t("content.itemListModelNotFound", { modelZUID })} />
    );
  }

  return (
    <WithLoader
      condition={
        !loading &&
        item &&
        isSuccessNewModelFields &&
        !isFetchingNewModelFields &&
        isRtkModelSettled
      }
      message={t("content.itemCreateLoading")}
    >
      <Stack component="section" height="100%">
        <Header
          onSave={save}
          model={model}
          isLoading={saving || isPublishing || isLoadingNewItem}
          isDirty={item?.dirty}
        />
        <Box
          display="grid"
          gridTemplateColumns="1fr minmax(0px, 40%)"
          bgcolor="grey.50"
          alignItems="center"
          gap={4}
          sx={{
            // 100 - Globaltopbar - (Header + Globaltopbar) && Prevents header from being hidden after create item error
            height: "calc(100vh - 54px - 130px)",
            p: 4,
            // Hide Scrollbar
            overflow: "auto",
            scrollbarWidth: "none", // FireFox
            msOverflowStyle: "none", // Edge
            "& ::-webkit-scrollbar": { display: "none" },
          }}
        >
          <Box minWidth={640} height="100%">
            {saveClicked && (hasErrors || hasSEOErrors) && (
              <Box mb={3}>
                <FieldError
                  ref={fieldErrorRef}
                  errors={{ ...fieldErrors, ...SEOErrors }}
                  fields={activeFields}
                />
              </Box>
            )}
            <AIGeneratorProvider>
              {model?.type === "block" && (
                <Meta
                  onUpdateSEOErrors={(errors: FieldErrors) => {
                    setSEOErrors(errors);
                  }}
                  item={item}
                  isSaving={saving}
                  ref={metaRef}
                  errors={SEOErrors}
                />
              )}
              <Editor
                // @ts-ignore no types
                itemZUID={itemZUID}
                item={item}
                items={content}
                instance={instance}
                modelZUID={modelZUID}
                model={model}
                fields={fields}
                onSave={save}
                dispatch={dispatch}
                loading={loading}
                saving={saving}
                isDirty={item?.dirty}
                fieldErrors={fieldErrors}
                // @ts-ignore  untyped component
                onUpdateFieldErrors={(errors: FieldErrors) => {
                  updateFieldErrors(errors);
                }}
              />
              {model?.type !== "block" && (
                <Meta
                  onUpdateSEOErrors={(errors: FieldErrors) => {
                    setSEOErrors(errors);
                  }}
                  item={item}
                  isSaving={saving}
                  ref={metaRef}
                  errors={SEOErrors}
                />
              )}
            </AIGeneratorProvider>
          </Box>

          <Box position="sticky" top={0} alignSelf="flex-start" maxWidth={620}>
            {model?.type !== "dataset" && model?.type !== "block" && (
              <>
                <SocialMediaPreview />
                <Button
                  variant="text"
                  color="inherit"
                  size="large"
                  onClick={() => metaRef.current?.triggerAIGeneratedFlow?.()}
                  startIcon={
                    <>
                      <svg width={0} height={0}>
                        <linearGradient
                          id="gradientFill"
                          x1={1}
                          y1={0}
                          x2={1}
                          y2={1}
                        >
                          <stop
                            offset="0%"
                            stopColor={theme.palette.info.main}
                          />
                          <stop
                            offset="50%"
                            stopColor={theme.palette.pink[500]}
                          />
                          <stop
                            offset="100%"
                            stopColor={theme.palette.purple[600]}
                          />
                        </linearGradient>
                      </svg>
                      <Brain sx={{ fill: "url(#gradientFill)" }} />
                    </>
                  }
                  sx={{
                    mt: 1.5,
                  }}
                >
                  {t("content.itemCreateImproveWithAI")}
                </Button>
              </>
            )}
          </Box>
        </Box>
      </Stack>
      {isScheduleDialogOpen && !isLoadingNewItem && (
        <SchedulePublish
          item={newItemData as ContentItemWithDirtyAndPublishing}
          onClose={() => {
            setIsScheduleDialogOpen(false);

            if (willRedirect) {
              handleRedirect(newItemData?.meta?.ZUID);
            }
          }}
          onPublishNow={() => handlePublish(newItemZUID)}
          onScheduleSuccess={() => {
            setIsScheduleDialogOpen(false);

            if (willRedirect) {
              handleRedirect(newItemData?.meta?.ZUID);
            }
          }}
        />
      )}
    </WithLoader>
  );
};
