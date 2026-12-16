import cloneDeep from "lodash/cloneDeep";

import i18n from "shell/i18n";
import { notify } from "shell/store/notifications";
import { request } from "utility/request";
import {
  toSuccess,
  toRequestFailure,
  toValidationFailure,
} from "utility/requestResult";
import instanceZUID from "utility/instanceZUID";
import { fetchNav, navContent } from "apps/content-editor/src/store/navContent";
import { instanceApi } from "../../shell/services/instance";
import { cloudFunctionsApi } from "../services/cloudFunctions";

export function content(state = {}, action) {
  const item = state[action.itemZUID];

  if (action.itemZUID && !item) {
    console.error(`Missing Item: ${action.itemZUID}`);
  }

  switch (action.type) {
    case "GENERATE_NEW_ITEM":
    case "FETCH_ITEM_SUCCESS":
      // We only allow items which include meta, web & data
      if (
        action.itemZUID &&
        action.data &&
        action.data.meta &&
        action.data.web &&
        action.data.data
      ) {
        // Only update items that don't exist locally or that are not dirty
        // otherwise we lose users local changes
        if (!state[action.itemZUID] || !state[action.itemZUID].dirty) {
          return {
            ...state,
            [action.itemZUID]: {
              ...state[action.itemZUID],
              ...action.data,
            },
          };
        } else {
          return state;
        }
      } else {
        console.error("Broken item", action.data);
        return state;
      }

    case "LOAD_ITEM_VERSION":
      return {
        ...state,
        [action.itemZUID]: {
          ...state[action.itemZUID],
          ...action.data,
          dirty: false,
        },
      };

    case "FETCH_ITEMS_SUCCESS":
    case "SEARCH_ITEMS_SUCCESS":
    case "LOADED_LOCAL_ITEMS":
      if (action.data) {
        let items = { ...state };

        Object.keys(action.data).forEach((itemZUID) => {
          // Ensure all items include meta, web & data

          if (
            action.data[itemZUID] &&
            action.data[itemZUID].meta &&
            action.data[itemZUID].web &&
            action.data[itemZUID].data
          ) {
            // Only update items that don't exist locally or that are not dirty
            // otherwise we lose users local changes
            if (!items[itemZUID] || !items[itemZUID].dirty) {
              items[itemZUID] = {
                // Keep derived publishing/scheduling state when updating items
                ...items[itemZUID],
                ...action.data[itemZUID],
                dirty: false,
              };
            }
          }
        });

        return items;
      } else {
        return state;
      }

    case "FETCH_ITEM_PUBLISHING":
      if (action.payload.data[action.payload.itemZUID]) {
        state[action.payload.itemZUID] = {
          ...state[action.payload.itemZUID],
          ...action.payload.data[action.payload.itemZUID],
        };
      } else if (state[action.payload.itemZUID]) {
        // no publish or schedule records so remove them from the item
        const { publishing, scheduling, ...rest } =
          state[action.payload.itemZUID];
        state[action.payload.itemZUID] = rest;
      }

      return { ...state };

    case "FETCH_ITEMS_PUBLISHING":
      let newState = { ...state };

      Object.keys(action.data).forEach((itemZUID) => {
        // Update publishings for items we have on hand
        if (newState[itemZUID]) {
          newState[itemZUID] = {
            ...newState[itemZUID],
            ...action.data[itemZUID],
          };
        } else {
          // Otherwise we store an empty record so when the item is eventually loaded
          // we will have it's publishing state preloaded
          // We ensure data, meta & web exist so we don't break the data shape expectations
          newState[itemZUID] = {
            data: {},
            meta: {},
            web: {},
            ...action.data[itemZUID],
          };
        }
      });

      return newState;

    case "REMOVE_ITEM":
      let removed = { ...state };
      const itemToRemove = removed[action.itemZUID];
      // Get the item ZUIDs of all the siblings for multi-lang instances
      const siblingItems = itemToRemove?.siblings
        ? Object.values(itemToRemove.siblings)?.filter(
            (item) => item !== action.itemZUID
          )
        : [];

      // Remove the actual item
      delete removed[action.itemZUID];
      // Remove siblings in a diff language for multi-lang instances
      if (siblingItems.length) {
        siblingItems.forEach((itemZUID) => {
          delete removed[itemZUID];
        });
      }

      return removed;

    case "SET_ITEM_WEB":
      if (item) {
        return {
          ...state,
          [action.itemZUID]: {
            ...item,
            web: {
              ...item.web,
              [action.key]: action.value,
            },
            dirty: true,
          },
        };
      }
      return state;

    case "SET_ITEM_DATA":
      if (item) {
        return {
          ...state,
          [action.itemZUID]: {
            ...item,
            data: {
              ...item.data,
              [action.key]: action.value,
            },
            dirty: true,
          },
        };
      }
      return state;

    case "SET_ITEM_META":
      if (item) {
        return {
          ...state,
          [action.itemZUID]: {
            ...item,
            meta: {
              ...item.meta,
              [action.key]: action.value,
            },
            dirty: true,
          },
        };
      }
      return state;

    case "MARK_ITEM_DIRTY":
      if (item) {
        return {
          ...state,
          [action.itemZUID]: {
            ...item,
            dirty: true,
          },
        };
      }
      return state;

    case "UNMARK_ITEMS_DIRTY":
      return Object.keys(state).reduce((acc, itemZUID) => {
        if (state[itemZUID].dirty && action.items.includes(itemZUID)) {
          acc[itemZUID] = { ...state[itemZUID] };
          acc[itemZUID].dirty = false;
        } else {
          acc[itemZUID] = state[itemZUID];
        }
        return acc;
      }, {});

    case "START_CAPTURING_SCREENSHOT":
      return {
        ...state,
        [action.itemZUID]: {
          ...state[action.itemZUID],
          capturingScreenshot: true,
        },
      };

    case "DONE_CAPTURING_SCREENSHOT":
      return {
        ...state,
        [action.itemZUID]: {
          ...state[action.itemZUID],
          capturingScreenshot: false,
        },
      };

    default:
      return state;
  }
}

// create the new item in the store
export function generateItem(modelZUID, data = {}, web = {}) {
  return (dispatch, getState) => {
    const state = getState();
    const itemZUID = `new:${modelZUID}`;
    const item = {
      dirty: false,
      data,
      web: {
        ...web,
        canonicalTagMode: 1,
      },
      meta: {
        ZUID: itemZUID,
        langID: 1,
        contentModelZUID: modelZUID,
        createdByUserZUID: state.user.user_zuid,
        createdAt: new Date().toISOString(),
      },
    };

    dispatch({
      type: "GENERATE_NEW_ITEM",
      itemZUID: itemZUID,
      data: item,
    });

    return item;
  };
}

// API call actions

export function fetchItem(modelZUID, itemZUID) {
  return (dispatch) => {
    return dispatch({
      type: "FETCH_RESOURCE",
      uri: `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items/${itemZUID}`,
      rejectOnError: true,
      handler: (res) => {
        if (res.data === null) {
          dispatch({
            type: "REMOVE_ITEM",
            itemZUID,
          });
          return toSuccess(res);
        }

        // Only insert valid items into state
        if (res?.data?.meta?.ZUID) {
          dispatch({
            type: "FETCH_ITEM_SUCCESS",
            data: { ...res.data, dirty: false },
            itemZUID,
          });
        }
        return toSuccess(res);
      },
    }).catch((err) => {
      console.error("Failed to fetch item:", err);
      const failure = toRequestFailure(err);

      if (failure.status === 404) {
        dispatch({
          type: "REMOVE_ITEM",
          itemZUID,
        });
      }

      // Resolves a request failure, callers check `ok`
      return failure;
    });
  };
}

export function searchItems(
  term,
  query = {
    order: "created",
    dir: "DESC",
    limit: "100",
  },
  signal,
  { silent = false } = {}
) {
  return (dispatch) => {
    return dispatch({
      type: "FETCH_RESOURCE",
      signal,
      silent,
      uri: `${CONFIG.API_INSTANCE}/search/items?q=${term}&order=${
        query.order
      }&dir=${query.dir}&limit=${query.limit}${
        query.field ? `&field=${query.field}` : ""
      }`,
      handler: (res) => {
        if (res.status === 200 && Array.isArray(res.data)) {
          dispatch({
            type: "SEARCH_ITEMS_SUCCESS",
            data: res.data.reduce((acc, item) => {
              acc[item.meta.ZUID] = item;
              return acc;
            }, {}),
          });
        } else if (!silent) {
          dispatch(
            notify({
              kind: "warn",
              message: i18n.t("content.contentFetchResourceFailed", {
                status: res.status,
              }),
            })
          );
        }
        return res;
      },
      error: (err) => {
        // Superseded requests are aborted on purpose
        if (err?.name === "AbortError" || silent) return;
        dispatch(
          notify({
            kind: "warn",
            message: i18n.t("content.contentSearchItemFailed", {
              error: err?.message || err || "",
            }),
          })
        );
      },
    });
  };
}

export function fetchItems(modelZUID, options = {}) {
  if (!modelZUID) {
    console.error("content:fetchItems() Missing modelZUID");
    console.trace();
    return () => {};
  }

  options.limit = options.limit || 100;
  options.page = options.page || 1;

  return (dispatch, getState) => {
    // TODO load items for selected lang
    // const state = getState();
    // const lang = state.user.selected_lang;

    // if (!options.lang) {
    //   options.lang = lang;
    // }

    const params = new URLSearchParams(options).toString();

    return dispatch({
      type: "FETCH_RESOURCE",
      uri: `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items?${params}`,
      handler: (res) => {
        if (res.status === 400) {
          dispatch(
            notify({
              kind: "warn",
              message: res.error,
            })
          );
        }

        if (res.status === 200) {
          dispatch({
            type: "FETCH_ITEMS_SUCCESS",
            data: res.data
              .filter((item) => {
                if (item.meta && item.web && item.data) {
                  return true;
                } else {
                  console.error("Broken item", item);
                  return false;
                }
              }) // We only allow items which include meta, web & data
              .reduce((acc, item) => {
                acc[item.meta.ZUID] = item;
                return acc;
              }, {}),
          });
        }

        return res;
      },
    }).catch((err) => {
      console.error("fetchItems failed:", err);
    });
  };
}

// NOTE has major performance issues on large sites. Will most likely remove this code
// export function fetchAllItems() {
//   return (dispatch, getState) => {
//     const state = getState();
//     const modelZUIDs = Object.keys(state.models);
//
//     const modelReqs = modelZUIDs.map(ZUID => dispatch(fetchItems(ZUID)));
//
//     return Promise.all(modelReqs)
//       .then(res => {
//         console.log("Fetched all items", res);
//       })
//       .catch(err => {
//         console.error("Error fetching all items", err);
//       });
//   };
// }

export function saveItem({
  itemZUID,
  action = "",
  skipContentItemValidation = false,
  itemOverride = null,
}) {
  return (dispatch, getState) => {
    const state = getState();
    const item = itemOverride || cloneDeep(state.content[itemZUID]);
    const model = state.models[item.meta.contentModelZUID];
    const instance = state.instance;
    const previewLock = state.settings.instance.find(
      (setting) => setting.key === "preview_lock_password" && setting.value
    );
    const itemBlockPreviewUrl = `${instance.randomHashID}${
      CONFIG.URL_PREVIEW
    }/-/block/${model?.name}.html?variant=${itemZUID}&version=${
      item?.web?.version + 1
    }${
      previewLock?.value ? `&zpw=${previewLock.value}` : ""
    }&_bypassError=true&preview=global`;
    const fields = Object.keys(state.fields)
      .filter(
        (fieldZUID) =>
          state.fields[fieldZUID].contentModelZUID ===
          item.meta.contentModelZUID
      )
      .map((fieldZUID) => state.fields[fieldZUID]);

    // Check required fields are not empty strings or null valuess
    // Some falsey values are allowed. e.g. false, 0
    const missingRequired = fields.filter(
      (field) =>
        field.required &&
        field?.name !== "og_image" &&
        (item.data[field.name] === "" || item.data[field.name] === null)
    );

    // Check minlength is satisfied
    const lackingCharLength = fields?.filter(
      (field) =>
        field.settings?.minCharLimit &&
        (item.data[field.name]?.length < field.settings?.minCharLimit ||
          !item.data[field.name])
    );

    const regexPatternMismatch = fields?.filter(
      (field) =>
        field.settings?.regexMatchPattern &&
        !new RegExp(field.settings?.regexMatchPattern).test(
          item.data[field.name]
        )
    );

    const regexRestrictPatternMatch = fields?.filter(
      (field) =>
        field.settings?.regexRestrictPattern &&
        new RegExp(field.settings?.regexRestrictPattern).test(
          item.data[field.name]
        )
    );

    const invalidRange = fields?.filter(
      (field) =>
        field.settings?.minValue !== null &&
        field.settings?.maxValue !== null &&
        (item.data[field.name] < field.settings?.minValue ||
          item.data[field.name] > field.settings?.maxValue)
    );

    // Validates that block_selector fields contain the correct format 6-xxxx-xxxx.html?variant=7-xxxx-xxxx
    const invalidBlockVariantValue = fields?.filter((field) => {
      if (field.datatype === "block_selector" && !!item.data[field.name]) {
        if (!item.data[field.name]?.split("variant=")?.[1]) return true;

        return false;
      }

      return false;
    });

    // When skipContentItemValidation is true, this means that only the
    // SEO meta tags were changed, so we skip validating the content item
    if (
      !skipContentItemValidation &&
      (missingRequired?.length ||
        lackingCharLength?.length ||
        regexPatternMismatch?.length ||
        regexRestrictPatternMatch?.length ||
        invalidRange?.length ||
        invalidBlockVariantValue?.length)
    ) {
      return Promise.resolve(
        toValidationFailure({
          ...(!!missingRequired?.length && { missingRequired }),
          ...(!!lackingCharLength?.length && { lackingCharLength }),
          ...(!!regexPatternMismatch?.length && { regexPatternMismatch }),
          ...(!!regexRestrictPatternMatch?.length && {
            regexRestrictPatternMatch,
          }),
          ...(!!invalidRange?.length && { invalidRange }),
          ...(!!invalidBlockVariantValue?.length && {
            invalidBlockVariantValue,
          }),
        })
      );
    }

    if (item.web.metaDescription) {
      item.web.metaDescription = item.web.metaDescription.slice(0, 160);
    }
    if (item.web.metaTitle) {
      item.web.metaTitle = item.web.metaTitle.slice(0, 150);
    }
    if (item.web.metaLinkText) {
      item.web.metaLinkText = item.web.metaLinkText.slice(0, 150);
    }
    if (item.web.metaKeywords) {
      item.web.metaKeywords = item.web.metaKeywords.slice(0, 255);
    }

    if (model?.type === "block") {
      item.data.og_image = `https://storage.googleapis.com/${
        CONFIG.INSTANCE_SCREENSHOTS_BUCKET
      }/${itemBlockPreviewUrl
        ?.replaceAll("/", "!")
        ?.replaceAll("?", "!")}_1280_720.png`;
    }
    /*
      Nav item will not be found if item does exist in the nav such is the case
      when the item is in a dataset
    */
    const navItem = state.navContent.raw.find(
      (nav) => nav.ZUID === item.meta.ZUID
    );

    // fetch nav only when metaLinkText is updated
    if (item.web.metaLinkText !== navItem?.label) {
      dispatch(fetchNav());
    }

    return request(
      `${CONFIG.API_INSTANCE}/content/models/${item.meta.contentModelZUID}/items/${itemZUID}${action}`,
      {
        method: "PUT",
        json: true,
        rejectOnError: true,
        body: {
          data: item.data,
          meta: item.meta,
          web: item.web,
        },
      }
    )
      .then(async (res) => {
        dispatch(
          instanceApi.util.invalidateTags(["ContentNav", "ItemWorkflowStatus"])
        );
        dispatch(
          instanceApi.util.invalidateTags([{ type: "ItemVersions", itemZUID }])
        );
        dispatch({
          type: "UNMARK_ITEMS_DIRTY",
          items: [itemZUID],
        });

        // The save succeeded, so a failed refetch is returned alongside the
        // result for the caller to surface instead of failing the save
        const refetch = await dispatch(
          fetchItem(item.meta.contentModelZUID, itemZUID)
        );

        if (model?.type === "block") {
          /*
          Not awaiting this because capturing the screenshot is not critical to the save operation
          and we don't want to hold up the user
          */
          dispatch({
            type: "START_CAPTURING_SCREENSHOT",
            itemZUID,
          });

          dispatch(
            cloudFunctionsApi.endpoints.createScreenshot.initiate(
              `${CONFIG.URL_PREVIEW_PROTOCOL}${itemBlockPreviewUrl}`
            )
          ).then(() => {
            dispatch(
              instanceApi.util.invalidateTags([
                "ContentItems",
                "ItemWorkflowStatus",
              ])
            );
            dispatch({
              type: "DONE_CAPTURING_SCREENSHOT",
              itemZUID,
            });
          });
        }

        zesty.trigger("PREVIEW_REFRESH");

        return {
          ...toSuccess(res),
          ...(!refetch.ok && { refetchFailure: refetch }),
        };
      })
      .catch((err) => {
        console.error("Failed to save item:", err);
        // Item stays dirty
        return toRequestFailure(err);
      });
  };
}

export function createItem({ modelZUID, itemZUID, skipPathPartValidation }) {
  return (dispatch, getState) => {
    const state = getState();
    let item = cloneDeep(state.content[itemZUID]);
    const model = state.models[item.meta.contentModelZUID];
    const fields = Object.keys(state.fields)
      .filter(
        (fieldZUID) => state.fields[fieldZUID].contentModelZUID === modelZUID
      )
      .map((fieldZUID) => state.fields[fieldZUID]);

    // Temp ZUID for store lookups
    delete item.meta.ZUID;
    // Temp timestamp for sorting
    delete item.meta.createdAt;

    // Remove content item data keys that are not in the fields list, this handles the case where a field is deleted/renamed from the model while the item is being created
    Object.keys(item.data).forEach((key) => {
      if (!fields.find((field) => field.name === key)) {
        delete item.data[key];
      }
    });

    // cover cases where the creating user zuid is missing
    if (!item.meta.createdByUserZUID) {
      item.meta.createdByUserZUID = state.user.user_zuid;
    }

    // Check required fields are not empty, except the og and tc fields since these
    // are handled by the meta component
    const missingRequired =
      model?.type === "block"
        ? false
        : fields.filter((field) => {
            if (
              !field.deletedAt &&
              ![
                "og_image", // skip og_image validation
                "og_title",
                "og_description",
                "tc_title",
                "tc_description",
              ].includes(field.name) &&
              field.required
            ) {
              if (!item.data[field.name] && item.data[field.name] != 0) {
                return true;
              }
            }
            return false;
          });

    // Block and dataset items do not require SEO fields
    let hasMissingRequiredSEOFields = false;

    if (model?.type !== "block" && model?.type !== "dataset") {
      const metaTitle = item?.web?.metaTitle;
      const isMetaTitleBlank =
        typeof metaTitle === "string" ? !metaTitle.trim() : !metaTitle;

      if (skipPathPartValidation) {
        hasMissingRequiredSEOFields = isMetaTitleBlank;
      } else {
        hasMissingRequiredSEOFields = isMetaTitleBlank || !item?.web?.pathPart;
      }
    }

    // Check minlength is satisfied
    const lackingCharLength = fields?.filter(
      (field) =>
        field.settings?.minCharLimit &&
        (item.data[field.name]?.length < field.settings?.minCharLimit ||
          !item.data[field.name])
    );

    const regexPatternMismatch = fields?.filter(
      (field) =>
        field.settings?.regexMatchPattern &&
        !new RegExp(field.settings?.regexMatchPattern).test(
          item.data[field.name]
        )
    );

    const regexRestrictPatternMatch = fields?.filter(
      (field) =>
        field.settings?.regexRestrictPattern &&
        new RegExp(field.settings?.regexRestrictPattern).test(
          item.data[field.name]
        )
    );

    const invalidRange = fields?.filter(
      (field) =>
        field.settings?.minValue !== null &&
        field.settings?.maxValue !== null &&
        (item.data[field.name] < field.settings?.minValue ||
          item.data[field.name] > field.settings?.maxValue)
    );

    // Validates that block_selector fields contain the correct format 6-xxxx-xxxx.html?variant=7-xxxx-xxxx
    const invalidBlockVariantValue = fields?.filter((field) => {
      if (field.datatype === "block_selector" && !!item.data[field.name]) {
        if (!item.data[field.name]?.split("variant=")?.[1]) return true;

        return false;
      }

      return false;
    });

    if (
      missingRequired?.length ||
      lackingCharLength?.length ||
      regexPatternMismatch?.length ||
      regexRestrictPatternMatch?.length ||
      invalidRange?.length ||
      hasMissingRequiredSEOFields ||
      invalidBlockVariantValue?.length
    ) {
      return Promise.resolve(
        toValidationFailure({
          ...(!!missingRequired?.length && { missingRequired }),
          ...(!!lackingCharLength?.length && { lackingCharLength }),
          ...(!!regexPatternMismatch?.length && { regexPatternMismatch }),
          ...(!!regexRestrictPatternMatch?.length && {
            regexRestrictPatternMatch,
          }),
          ...(!!invalidRange?.length && { invalidRange }),
          ...(!!invalidBlockVariantValue?.length && {
            invalidBlockVariantValue,
          }),
        })
      );
    }

    if (item.web.metaDescription) {
      item.web.metaDescription = item.web.metaDescription.slice(0, 160);
    }

    return request(`${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items`, {
      method: "POST",
      json: true,
      rejectOnError: true,
      body: {
        data: item.data,
        web: item.web,
        meta: item.meta,
      },
    })
      .then(async (res) => {
        dispatch(
          instanceApi.util.invalidateTags(["ContentNav", "ContentItems"])
        );
        dispatch({
          type: "REMOVE_ITEM",
          itemZUID,
        });

        if (model?.type === "block") {
          // The item exists at this point, so a failure of this follow-up
          // save does not fail the create
          const newItem = await dispatch(
            fetchItem(item.meta.contentModelZUID, res?.data?.ZUID)
          );
          if (newItem.ok && newItem.data) {
            await dispatch(
              saveItem({
                itemZUID: res?.data?.ZUID,
                itemOverride: newItem.data,
              })
            );
          }
        }
        return toSuccess(res);
      })
      .catch((err) => {
        console.error("Failed to create item:", err);
        return toRequestFailure(err);
      });
  };
}

export function deleteItem(modelZUID, itemZUID) {
  return (dispatch) => {
    return request(
      `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items/${itemZUID}`,
      {
        method: "DELETE",
      }
    )
      .then((res) => {
        if (res.status >= 400) {
          dispatch(
            notify({
              message: i18n.t("content.deleteItemFailure", {
                statusText: res.statusText,
              }),
              kind: "error",
            })
          );
        } else {
          dispatch(instanceApi.util.invalidateTags(["ContentNav"]));
          dispatch({
            type: "REMOVE_ITEM",
            itemZUID,
          });
          dispatch(
            notify({
              message: i18n.t("content.deleteItemSuccess"),
              kind: "save",
            })
          );
        }
        return res;
      })
      .catch((err) => {
        console.error("Failed to delete item:", err);
        return err;
      });
  };
}

export function publish(modelZUID, itemZUID, data, meta = {}) {
  return (dispatch, getState) => {
    const item = getState().content[itemZUID];
    let title;

    if (item) {
      title = `"${item.web.metaTitle || item.web.metaLinkText}" version ${
        data.version
      }`;
    } else {
      title = `item ${itemZUID} version ${data.version}`;
    }

    return request(
      `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items/${itemZUID}/publishings`,
      {
        method: "POST",
        json: true,
        body: {
          publishAt: "now", //default
          unpublishAt: "never", //default
          ...data,
        },
      }
    )
      .then((res) => {
        if (res.status >= 400) {
          return Promise.reject(new Error(res.error));
        }
      })
      .then(() => {
        let message;

        if (data.publishAt !== "now" && !!data.publishAt) {
          message = i18n.t("content.scheduledPublish", {
            title,
            time: meta.localTime,
            timezone: meta.localTimezone,
          });
        } else if (
          data.publishAt === "now" &&
          !!data?.unpublishAt &&
          data?.unpublishAt !== "never"
        ) {
          message = i18n.t("content.scheduledUnpublish", {
            title,
            time: meta.localTime,
            timezone: meta.localTimezone,
          });
        } else if (data.publishAt === "now" && data?.unpublishAt === "never") {
          message = i18n.t("content.cancelledScheduledUnpublish", { title });
        } else {
          message = i18n.t("content.publishedNow", { title });
        }

        return dispatch(notify({ message, kind: "success" }));
      })
      .then(() => {
        dispatch(
          instanceApi.util.invalidateTags([
            { type: "ItemPublishing", itemZUID },
          ])
        );
        return dispatch(fetchItemPublishing(modelZUID, itemZUID));
      })
      .catch(() => {
        let message;
        if (data.publishAt === "now" && data?.unpublishAt === "never") {
          message = i18n.t("content.errorCancellingScheduledUnpublish", {
            title,
          });
        } else if (data.publishAt !== "now" && !!data.publishAt) {
          message = i18n.t("content.errorScheduling", { title });
        } else if (
          data.publishAt === "now" &&
          !!data.unpublishAt &&
          data.unpublishAt !== "never"
        ) {
          message = i18n.t("content.errorSchedulingUnpublish", { title });
        } else {
          message = i18n.t("content.errorPublishing", { title });
        }
        dispatch(notify({ message, kind: "error" }));
        return { error: message };
      });
  };
}

export function unpublish(modelZUID, itemZUID, publishZUID, options = {}) {
  return (dispatch, getState) => {
    const instance = getState().instance;
    const item = getState().content[itemZUID];

    let title;
    if (item?.web) {
      title = `"${item.web.metaTitle || item.web.metaLinkText}"`;
    } else {
      title = `item ${itemZUID}`;
    }

    return request(
      `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items/${itemZUID}/publishings/${publishZUID}`,
      {
        method: "DELETE",
      }
    )
      .then((res) => {
        if (res.error) {
          return Promise.reject(new Error(res.error));
        }

        const message = options.version
          ? i18n.t("content.unscheduledVersion", { version: options.version })
          : i18n.t("content.unpublished", { title });

        return dispatch(
          notify({
            message,
            kind: "success",
          })
        );
      })
      .then(() => {
        dispatch(
          instanceApi.util.invalidateTags([
            { type: "ItemPublishing", itemZUID },
          ])
        );
        return dispatch(fetchItemPublishing(modelZUID, itemZUID));
      })
      .catch(() => {
        const message = options.version
          ? i18n.t("content.errorUnschedulingVersion", {
              version: options.version,
            })
          : i18n.t("content.errorUnpublishing", { title });
        dispatch(notify({ message, kind: "error" }));
        return { error: message };
      });
  };
}

export function fetchItemPublishing(modelZUID, itemZUID) {
  return (dispatch) => {
    return dispatch({
      type: "FETCH_RESOURCE",
      uri: `${CONFIG.API_INSTANCE}/content/models/${modelZUID}/items/${itemZUID}/publishings`,
      handler: (res) => {
        if (Array.isArray(res.data)) {
          dispatch({
            type: "FETCH_ITEM_PUBLISHING",
            payload: {
              data: parsePublishState(res.data),
              itemZUID,
            },
          });
          dispatch(
            instanceApi.util.invalidateTags([
              { type: "ItemPublishing", id: itemZUID },
            ])
          );
        }
      },
      error: (err) => {
        dispatch(
          notify({
            kind: "warn",
            message: i18n.t("content.failedFetchItemPublishing", {
              error: err?.message || err || "",
            }),
          })
        );
      },
    });
  };
}

export function fetchItemPublishings() {
  return (dispatch) => {
    return dispatch({
      type: "FETCH_RESOURCE",
      // reduce initial limit since publishings will be fetched per model
      uri: `${CONFIG.API_INSTANCE}/content/items/publishings?limit=10000`,
      handler: (res) => {
        if (res.status === 200) {
          dispatch({
            type: "FETCH_ITEMS_PUBLISHING",
            data: parsePublishState(res.data),
          });
        } else {
          dispatch(
            notify({
              kind: "warn",
              message: i18n.t("content.failedFetchItemPublishings", {
                status: res.status,
                error: res.error || "",
              }),
            })
          );
        }
      },
      error: (err) => {
        dispatch(
          notify({
            kind: "warn",
            message: i18n.t("content.failedFetchItemPublishingsError", {
              error: err?.message || err || "",
            }),
          })
        );
      },
    });
  };
}

export function fetchAllModelPublishings({
  modelZUID,
  limit = 10000, // 10k limit for optimal 2-second response times
  showDeleted = null,
  showDeletedItems = null,
  showActiveOnly = null,
}) {
  return async (dispatch) => {
    try {
      const allData = [];
      let currentPage = 1;
      while (true) {
        const params = new URLSearchParams({
          limit,
          page: currentPage,
          ...(showDeleted && { showDeleted }),
          ...(showDeletedItems && { showDeletedItems }),
          ...(showActiveOnly && { showActiveOnly }),
        });

        const uri = `${
          CONFIG.API_INSTANCE
        }/content/models/${modelZUID}/items/publishings?${params?.toString()}`;
        const response = await dispatch({ type: "FETCH_RESOURCE", uri });

        if (response?.error) {
          throw new Error(response.error);
        }

        if (!response?.data?.length) {
          break;
        }

        allData.push(...response.data);

        // Stop if we've reached the last page
        if (response.data.length < limit) {
          break;
        }
        //set next page
        currentPage++;
      }
      if (allData.length > 0) {
        dispatch({
          type: "FETCH_ITEMS_PUBLISHING",
          data: parsePublishState(allData),
        });
      }
    } catch (error) {
      dispatch(
        notify({
          kind: "warn",
          message: i18n.t("content.failedFetchModelPublishings", {
            error: error.message,
          }),
        })
      );
    }
  };
}

export function checkLock(itemZUID) {
  return () => {
    return request(
      `${CONFIG.SERVICE_REDIS_GATEWAY}/door/knock?path=${itemZUID}&instanceZUID=${instanceZUID}`,
      {
        credentials: "omit",
      }
    ).catch((err) => {
      console.error("checkLock failed:", err);
    });
  };
}

export function unlock(itemZUID) {
  return () => {
    return request(
      `${CONFIG.SERVICE_REDIS_GATEWAY}/door/unlock?path=${itemZUID}&instanceZUID=${instanceZUID}`,
      {
        credentials: "omit",
      }
    ).catch((err) => {
      console.error("unlock failed:", err);
    });
  };
}

export function lock(itemZUID) {
  return (dispatch, getState) => {
    const user = getState().user;
    if (user) {
      return request(`${CONFIG.SERVICE_REDIS_GATEWAY}/door/lock`, {
        method: "POST",
        credentials: "omit",
        json: true,
        body: {
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          userZUID: user.ZUID,
          path: itemZUID,
          instanceZUID,
        },
      }).catch((err) => {
        console.error("unlock failed:", err);
      });
    }
  };
}

/**
  Every item can have a publishings and schedulings state

  @items array of publish/schedule objects
  @return {
    itemZUID: {
      publishings: {},
      schedulings: {}
    },
    ...
  }
**/
function parsePublishState(records) {
  let publishStates = {};

  records.forEach((record) => {
    // 1) Ensure we have a record setup with shape
    if (!publishStates[record.itemZUID]) {
      publishStates[record.itemZUID] = {
        publishing: {},
        scheduling: {},
      };
    }

    // 2) Determine if this is a publish or schedule record

    // NEVER PUBLISHED ITEM
    // Empty res.data array

    // SCHEDULED NEVER PUBLISHED ITEM
    // 0	{…}
    // ZUID	18-773b0cc-c8j5mr
    // itemZUID	7-9a87a6b9b5-13d5k4
    // version	1
    // versionZUID	9-90a9baf9b6-tqxx02
    // publishAt	2018-12-21T00:26:00Z    <-- publishAt is in the future to indicate scheduled
    // unpublishAt	null
    // publishedByUserZUID	5-44ccc74-tr1vmph
    // createdAt	2018-12-18T00:26:52Z
    // updatedAt	2018-12-18T00:26:52Z

    // PUBLISHED ITEM
    // 0	{…}
    // ZUID	18-773b176-1llgj6
    // itemZUID	7-9a87a6b9b5-13d5k4
    // version	2
    // versionZUID	9-80d6b3b6ea-s01c08
    // publishAt	2018-12-18T00:29:42Z   <-- publishAt is in the past to indicate published now
    // unpublishAt	null
    // publishedByUserZUID	5-44ccc74-tr1vmph
    // createdAt	2018-12-18T00:29:43Z
    // updatedAt	2018-12-18T00:29:43Z

    // UNPUBLISHED ITEM
    // ZUID	18-7623b41-dd16lt
    // itemZUID	7-75d3a25-bbwlf5
    // version	17
    // versionZUID	9-7623b41-4nzvt2
    // publishAt	2018-12-04T18:36:49Z
    // unpublishAt	2018-12-14T19:26:45Z
    // publishedByUserZUID	5-44ccc74-3mkkrv
    // createdAt	2018-12-04T18:36:49Z
    // updatedAt	2018-12-14T19:23:46Z

    // PUBLISHED AND SCHEDULED ITEM
    // 0	{…}
    // ZUID	18-773b1e0-lznfhp
    // itemZUID	7-9a87a6b9b5-13d5k4
    // version	3
    // versionZUID	9-c2a1ba9f82-qpm8lk
    // publishAt	2018-12-28T00:26:00Z
    // unpublishAt	null
    // publishedByUserZUID	5-44ccc74-tr1vmph
    // createdAt	2018-12-18T00:31:28Z
    // updatedAt	2018-12-18T00:31:28Z
    // 1	{…}
    // ZUID	18-773b176-1llgj6
    // itemZUID	7-9a87a6b9b5-13d5k4
    // version	2
    // versionZUID	9-80d6b3b6ea-s01c08
    // publishAt	2018-12-18T00:29:42Z
    // unpublishAt	2018-12-28T00:26:00Z
    // publishedByUserZUID	5-44ccc74-tr1vmph
    // createdAt	2018-12-18T00:29:43Z
    // updatedAt	2018-12-18T00:31:28Z

    //////////////////

    /**
      How to determine if an item is published, scheduled or unpublished

      publishAtGMT                        unpublishAtGMT
      2018-12-02                          2018-12-08
      <---------------------------------->

      ^nowGMT (scheduled)
      ^nowGMT (published)
      ^nowGMT (unpublished)

      If `publishAt` is set but unpublishAt is not you only need to determine if `nowGMT` is after `publishAt`. a.k.a is it live
      If both `publishAt` and `unpublishAt` are set you need determine all 3 states.
    **/
    const nowMs = Date.now();
    const publishAtMs = record.publishAt ? Date.parse(record.publishAt) : NaN;
    const unpublishAtMs = record.unpublishAt
      ? Date.parse(record.unpublishAt)
      : NaN;

    // Current time is before publishAt so it is scheduled
    if (Number.isFinite(publishAtMs) && nowMs < publishAtMs) {
      record.isScheduled = true;

      // We don't null out `publishAt` so even if it is set we need to confirm
      // there is not a `unpublishAt` set and if so whether it has been passed
      if (Number.isFinite(unpublishAtMs) && nowMs > unpublishAtMs) {
        record.isScheduled = false;
      }

      // Current time is after publishAt so it is published
    } else if (Number.isFinite(publishAtMs) && nowMs >= publishAtMs) {
      record.isPublished = true;

      // Current time has passed unpublishAt so it is un-published
      if (Number.isFinite(unpublishAtMs) && nowMs > unpublishAtMs) {
        record.isPublished = false;
      }
    } else {
      console.log("Unsure if this item is published or scheduled");
    }

    // 3) Set record if it's the most current version
    if (record.isScheduled) {
      if (
        !publishStates[record.itemZUID].scheduling.version ||
        publishStates[record.itemZUID].scheduling.version < record.version
      ) {
        publishStates[record.itemZUID].scheduling = record;
      }
    } else if (record.isPublished) {
      if (
        !publishStates[record.itemZUID].publishing.version ||
        publishStates[record.itemZUID].publishing.version < record.version
      ) {
        publishStates[record.itemZUID].publishing = record;
      }
    }
  });

  return publishStates;
}

// utility functions
export function fetchGlobalItem() {
  let globalsData = {};
  return (dispatch, getState) => {
    if (Object.keys(globalsData).length) {
      return globalsData;
    }

    const state = getState();
    const clippingsModelZUID = Object.keys(state.models).find(
      (modelZUID) => state.models[modelZUID].name === "clippings"
    );

    if (clippingsModelZUID) {
      const clippingsItemZUID = Object.keys(state.content).find((itemZUID) => {
        return (
          state.content[itemZUID] &&
          state.content[itemZUID].meta.contentModelZUID === clippingsModelZUID
        );
      });

      if (clippingsItemZUID) {
        globalsData = state.content[clippingsItemZUID].data;
      } else {
        dispatch(fetchItems(clippingsModelZUID));
      }
    }
    return globalsData;
  };
}
