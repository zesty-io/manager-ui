import {
  forwardRef,
  createRef,
  Fragment,
  useState,
  useRef,
  useEffect,
  useCallback,
} from "react";
import { connect, useDispatch } from "react-redux";
import { Trans, useTranslation } from "react-i18next";
import debounce from "lodash/debounce";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faDatabase,
  faExclamationTriangle,
  faFile,
  faListAlt,
  faEye,
} from "@fortawesome/free-solid-svg-icons";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import { alpha } from "@mui/material/styles";
import { theme } from "@zesty-io/material";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import SearchIcon from "@mui/icons-material/Search";

import Button from "@mui/material/Button";
import SortIcon from "@mui/icons-material/Sort";
import SortByAlphaIcon from "@mui/icons-material/SortByAlpha";
import PersonIcon from "@mui/icons-material/Person";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import PersonSearchIcon from "@mui/icons-material/PersonSearch";
import { isValid } from "date-fns";

import { Loader } from "shell/components/legacy/Loader";
import i18n from "shell/i18n";
import {
  formatDistanceToNowLocalized,
  formatLocalized,
} from "shell/i18n/dates";

import { searchItems } from "shell/store/content";
import { notify } from "shell/store/notifications";

const LEGACY_FONT_FAMILY = '"Mulish", Arial, Sans-Serif';

const bodyTextSx = {
  fontFamily: LEGACY_FONT_FAMILY,
  fontSize: theme.typography.body2.fontSize,
  fontWeight: 400,
  lineHeight: "24px",
  letterSpacing: 0,
};

const captionSx = {
  fontFamily: LEGACY_FONT_FAMILY,
  fontSize: theme.typography.caption.fontSize,
  fontWeight: 400,
  lineHeight: "16px",
  letterSpacing: 0,
};

const searchResultsSx = {
  position: "absolute",
  zIndex: 110,
  maxHeight: 700,
  minWidth: "max-content",
  // Firefox only
  "@supports (-moz-appearance: none)": {
    "@media only screen and (min-width: 2000px)": {
      minWidth: 850,
    },
  },
  listStyle: "none",
  overflow: "auto",
  boxShadow: `1px 1px 18px ${alpha(theme.palette.common.black, 122 / 255)}`,
  borderRadius: "0 4px 4px 4px",
  left: 0,
  top: 38,
};

const rowSx = {
  cursor: "pointer",
  color: "text.primary",
  bgcolor: "grey.100",
  borderBottom: `1px solid ${theme.palette.grey[300]}`,
  py: 2,
  px: 1.5,
  "&:hover": {
    bgcolor: "common.white",
  },
  "&:last-child": {
    borderBottom: "none",
  },
};

const actionsRowSx = {
  ...rowSx,
  position: "sticky",
  top: 0,
  display: "flex",
  flexDirection: "column",
  bgcolor: "common.white",
  "@media only screen and (min-width: 2000px)": {
    flexDirection: "row",
  },
};

const sortButtonSx = { mr: 1 };

const modelIconSx = { mr: 1, color: "text.secondary" };

export default forwardRef((props, providedRef) => {
  const dispatch = useDispatch();

  const [term, setTerm] = useState(props.value);
  const [loading, setLoading] = useState(false);
  const [refs, setRefs] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [showResults, setShowResults] = useState(false);

  // Allow for consumer to externally update term
  useEffect(() => {
    setTerm(props.value);
  }, [props.value]);

  const debouncedSearch = useCallback(
    debounce((term) => {
      if (term) {
        dispatch(searchItems(term))
          .then((res) => {
            if (res.status === 200) {
              let results = res.data;
              if (props.filterResults) {
                results = props.filterResults(results);
              }
              setRefs(results.map(() => createRef()));
              setSearchResults(results);
            } else {
              dispatch(
                notify({
                  kind: "warn",
                  message: i18n.t("shell.legacySearchError", { term }),
                })
              );
            }
          })
          .finally(() => setLoading(false));
      }
    }, 650),
    []
  );

  function handleKeyUp(evt) {
    // NOTE: Must happen before switch
    // If user starts typing into input reset showResults
    setShowResults(true);

    switch (evt.key) {
      case "ArrowUp":
      case "ArrowDown":
        // Navigate up/down search results
        const index =
          evt.key === "ArrowUp" ? selectedIndex - 1 : selectedIndex + 1;

        // Only allow index within the range of indexes
        if (index >= 0 && index < refs.length) {
          const optionRef = refs[index];

          if (optionRef?.current) {
            optionRef.current.scrollIntoView({
              block: "center",
              inline: "nearest",
            });
          }

          setSelectedIndex(index);
        }
        break;

      case "Enter":
        handleSelect(searchResults[selectedIndex]);
        break;

      default:
        setLoading(true);
        debouncedSearch(evt.target.value);
        break;
    }
  }

  function handleFocus(evt) {
    setShowResults(true);
  }

  function handleSelect(option) {
    props.onSelect(option);

    // optionally, clear term and close results list
    if (!props.keepResultsOnSelect) {
      setTerm("");
      setShowResults(false);
    }
  }

  // clear search results if user clicks outside of results list
  const searchRef = useRef(null);
  useEffect(() => {
    function handleClickOutside(evt) {
      if (searchRef.current && !searchRef.current.contains(evt.target)) {
        setShowResults(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [searchRef]);

  return (
    <Box
      data-cy="ContentSearch"
      className={props.className}
      ref={searchRef}
      sx={{ position: "relative" }}
    >
      <TextField
        placeholder={props.placeholder}
        type="search"
        variant="outlined"
        fullWidth
        size="small"
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
        }}
        onKeyUp={handleKeyUp}
        onFocus={handleFocus}
        ref={providedRef}
        value={term}
        onChange={(evt) => {
          let term = evt.target.value;
          setTerm(term);
        }}
      />

      {term && showResults && (
        <List
          term={term}
          loading={loading}
          options={searchResults}
          onSelect={handleSelect}
          refs={refs}
          selectedIndex={selectedIndex}
        />
      )}
    </Box>
  );
});

const List = connect((state) => {
  return {
    languages: state.languages,
    users: state.users,
    models: state.models,
  };
})((props) => {
  const { t } = useTranslation();
  const [sortType, setSortType] = useState("default");
  const [filterTerm, setFilterTerm] = useState("");

  const sortBy = {
    default: (a, b) => {
      if (a.meta.sort < b.meta.sort) {
        return -1;
      }
      if (a.meta.sort > b.meta.sort) {
        return 1;
      }
      return 0;
    },
    alpha: (a, b) => {
      if (a.web.metaTitle?.toLowerCase() < b.web.metaTitle?.toLowerCase()) {
        return -1;
      }
      if (a.web.metaTitle?.toLowerCase() > b.web.metaTitle?.toLowerCase()) {
        return 1;
      }
      return 0;
    },
    edited: (a, b) => {
      return (
        new Date(b.meta.updatedAt).getTime() -
        new Date(a.meta.updatedAt).getTime()
      );
    },
    created: (a, b) => {
      return (
        new Date(b.web.createdAt).getTime() -
        new Date(a.web.createdAt).getTime()
      );
    },
    user: (a, b) => {
      if (a.web.createdByUserZUID > b.web.createdByUserZUID) {
        return -1;
      }
      if (a.web.createdByUserZUID < b.web.createdByUserZUID) {
        return 1;
      }
      return 0;
    },
  };

  const filter = (opt) => {
    if (filterTerm) {
      const lang = props.languages.find(
        (lang) => lang.ID === props.opt?.meta?.langID
      );

      if (
        opt.web?.metaTitle?.includes(filterTerm) ||
        opt.web?.path?.includes(filterTerm) ||
        opt.meta?.version === filterTerm ||
        lang?.code?.includes(filterTerm)
      ) {
        return true;
      }
    } else {
      return true;
    }
  };

  return (
    <Box
      component="ul"
      sx={searchResultsSx}
      // NOTE we could get better performance if we handle the
      // onSelect event at this parent UL, by taking advantage of event bubbling
    >
      <Box component="li" sx={actionsRowSx}>
        <Box sx={{ mb: 2 }}>
          <Box component="p" sx={{ mb: 0.5 }}>
            {t("shell.legacySearchSortBy")}
          </Box>

          <Button
            variant="contained"
            sx={sortButtonSx}
            onClick={() => setSortType("default")}
            startIcon={<SortIcon />}
          >
            {t("shell.legacySearchSortDefault")}
          </Button>
          <Button
            variant="contained"
            sx={sortButtonSx}
            onClick={() => setSortType("alpha")}
            startIcon={<SortByAlphaIcon />}
          >
            {t("shell.legacySearchSortTitle")}
          </Button>
          <Button
            variant="contained"
            sx={sortButtonSx}
            onClick={() => setSortType("edited")}
            startIcon={<CalendarMonthIcon />}
          >
            {t("shell.legacySearchSortEdited")}
          </Button>
          <Button
            variant="contained"
            sx={sortButtonSx}
            onClick={() => setSortType("created")}
            startIcon={<PersonSearchIcon />}
          >
            {t("shell.legacySearchSortCreated")}
          </Button>
          <Button
            variant="contained"
            sx={sortButtonSx}
            onClick={() => setSortType("user")}
            startIcon={<PersonIcon />}
          >
            {t("shell.legacySearchSortUser")}
          </Button>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column" }}>
          <Box component="p" sx={{ mb: 0.5 }}>
            {t("shell.legacySearchFilterBy")}
          </Box>
          <TextField
            onChange={(evt) => setFilterTerm(evt.target.value)}
            size="small"
            variant="outlined"
            color="primary"
            fullWidth
          />
        </Box>
      </Box>

      {props.loading && (
        <Box component="li" sx={rowSx}>
          <Loader label={t("shell.legacySearchSearching")} />
        </Box>
      )}

      {!props.loading && !props.options.length && (
        <Box
          component="li"
          sx={{
            ...rowSx,
            fontFamily: LEGACY_FONT_FAMILY,
            fontSize: theme.typography.h3.fontSize,
            fontWeight: 200,
            lineHeight: "42px",
            letterSpacing: "0.32px",
          }}
        >
          <Trans
            i18nKey="shell.legacySearchNoResultsRich"
            values={{ term: props.term }}
            components={{ strong: <strong /> }}
          />
        </Box>
      )}

      {props.options
        .filter(filter)
        .sort(sortBy[sortType])
        .map((opt, i) => (
          <ListOption
            key={i}
            opt={opt}
            onSelect={props.onSelect}
            optRef={props.refs[i]}
            selectedIndex={props.selectedIndex}
            index={i}
            users={props.users}
            languages={props.languages}
            models={props.models}
          />
        ))}
    </Box>
  );
});

const ListOption = (props) => {
  const { t } = useTranslation();
  const createdBy = props.users.find(
    (user) => user.ZUID === props.opt?.web?.createdByUserZUID
  );

  const lang = props.languages.find(
    (lang) => lang.ID === props.opt?.meta?.langID
  );

  const createdDate = props.opt?.web?.createdAt
    ? new Date(props.opt.web.createdAt)
    : null;
  const createdOn =
    createdDate && isValid(createdDate)
      ? formatLocalized(createdDate, "MMM d, yyyy h:mm a")
      : "";
  const editedDate = props.opt?.meta?.updatedAt
    ? new Date(props.opt.meta.updatedAt)
    : null;
  const editedAgo =
    editedDate && isValid(editedDate)
      ? formatDistanceToNowLocalized(editedDate, { addSuffix: true })
      : "";

  let modelIcon;
  const model = props.models[props.opt.meta.contentModelZUID];
  if (model && model?.type) {
    if (model?.type === "dataset") {
      modelIcon = (
        <Box component={FontAwesomeIcon} icon={faDatabase} sx={modelIconSx} />
      );
    }
    if (model?.type === "templateset") {
      modelIcon = (
        <Box component={FontAwesomeIcon} icon={faFile} sx={modelIconSx} />
      );
    }
    if (model?.type === "pageset") {
      modelIcon = (
        <Box component={FontAwesomeIcon} icon={faListAlt} sx={modelIconSx} />
      );
    }
  }

  return (
    <Box
      component="li"
      onClick={() => props.onSelect(props.opt)}
      ref={props.optRef}
      sx={{
        ...rowSx,
        ...bodyTextSx,
        ...(props.selectedIndex === props.index && {
          bgcolor: "common.white",
        }),
      }}
    >
      {/* main line */}
      <Box
        component="p"
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
        }}
      >
        <Box
          component="span"
          sx={{
            fontFamily: LEGACY_FONT_FAMILY,
            fontSize: theme.typography.h5.fontSize,
            fontWeight: 400,
            lineHeight: "28px",
            letterSpacing: "0.08px",
          }}
        >
          {props.opt?.web?.metaTitle ? (
            <Fragment>
              {modelIcon}
              {props.opt.web.metaTitle}
            </Fragment>
          ) : (
            <Fragment>
              <FontAwesomeIcon icon={faExclamationTriangle} />{" "}
              {t("shell.legacySearchItemMissingMeta")}
            </Fragment>
          )}
        </Box>

        <Box
          component="span"
          sx={{ flexBasis: 80, justifyContent: "flex-end", display: "flex" }}
        >
          {lang?.code || ""}
        </Box>
      </Box>

      {/* path */}
      {props.opt?.web?.path && (
        <Box component="p" sx={bodyTextSx}>
          <Link
            underline="none"
            color="secondary"
            href={`${CONFIG.URL_PREVIEW_FULL}${props.opt.web.path}`}
            target="_blank"
          >
            <FontAwesomeIcon icon={faEye} />
            &nbsp;{props.opt.web.path}
          </Link>
        </Box>
      )}

      {/* meta */}
      <Box component="p" sx={captionSx}>
        {t("shell.legacySearchCreatedByOn", {
          name: createdBy
            ? `${createdBy.firstName} ${createdBy.lastName}`
            : t("shell.unknownUser"),
          date: createdOn,
        })}
      </Box>
      <Box component="p" sx={captionSx}>
        {t("shell.legacySearchVersionEdited", {
          version: props.opt?.meta?.version,
          editedAgo,
        })}
      </Box>
    </Box>
  );
};
