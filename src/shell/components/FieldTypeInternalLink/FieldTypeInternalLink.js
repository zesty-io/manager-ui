import React, { useState } from "react";
import debounce from "lodash/debounce";
import { useTranslation } from "react-i18next";
import { styled } from "@mui/material/styles";

import { Select, Option } from "shell/components/legacy/Select";

// The dropdown is absolutely positioned and shrink-to-fits to its content.
// The search input's intrinsic (~20ch) width forces it wider than the field,
// overflowing the page. Lock the popup to the field width and let the input
// shrink into it; wrap long option labels instead of stretching the popup.
const StyledSelect = styled(Select)({
  "& .selections": {
    boxSizing: "border-box",
    width: "100%",
    minWidth: "100%",
    maxWidth: "100%",
    "& input": {
      boxSizing: "border-box",
      minWidth: 0,
      width: "100%",
    },
    "& li": {
      whiteSpace: "normal",
      overflowWrap: "anywhere",
    },
  },
});

export const FieldTypeInternalLink = React.memo(function FieldTypeInternalLink(
  props
) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);

  const onSearch = debounce((term) => {
    if (term && props.onSearch) {
      setLoading(true);
      props.onSearch(term).then(() => {
        setLoading(false);
      });
    }
  }, 250);

  return (
    <article className={props.className}>
      <StyledSelect
        style={{
          width: 100,
        }}
        name={props.name}
        placeholder={props.placeholder}
        value={props.value && props.value !== "0" ? props.value : null}
        onSelect={(value, name) => {
          props.onChange(value ? value : null, name);
        }}
        onFilter={onSearch}
        // always render search input
        searchPlaceholder={t("shell.internalLinkSearchPlaceholder")}
        searchLength="0"
        loading={loading}
        error={props.error}
      >
        {/* You should always be able to unlink an internal link */}
        <Option
          value={props.defaultOptValue || null}
          text={props.defaultOptText || `— ${t("shell.internalLinkNone")} —`}
        />

        {props.options.map((option, i) => {
          return <Option key={i} {...option} />;
        })}
      </StyledSelect>
    </article>
  );
});
