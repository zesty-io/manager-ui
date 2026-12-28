import { Box, IconButton, Paper, Skeleton, Typography } from "@mui/material";
import { useDispatch, useSelector } from "react-redux";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  mcpApi,
  useGeminiGenerationMutation,
  useGetChatSessionLogQuery,
  useGetChatSessionsQuery,
} from "../../services/mcp";
import CloseIcon from "@mui/icons-material/Close";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import { useLocation } from "react-router";
import { useLocalStorage } from "react-use";
import { getRefRegistry } from "../../../engine/refRegistry";
import { AppState } from "shell/store/types";
import { useGetUsersRolesQuery } from "shell/services/accounts";
import { useGetContentModelsQuery } from "shell/services/instance";
import {
  ChatPrompt,
  ContentItemWithDirtyAndPublishing,
} from "shell/services/types";
import { ChatThread, ChatResponse, scrollToEnd } from "./components/ChatThread";
import { PromptImage, toImageFileZUIDs } from "./utils/attachments";
import { toChatResponses } from "./utils/parseResponse";
import { toAltTextEntry, useGenerateAltText } from "./hooks/useGenerateAltText";
import {
  buildPromptRequest,
  buildSuggestionsRequest,
} from "./utils/promptRequest";
import { ChatHistory } from "./components/ChatHistory";
import {
  isContentAppPath,
  isContentMetaPath,
  isBlocksPath,
  isCodeAppPath,
  isAIDrawerSupportedPath,
} from "utility/isAIDrawerSupportedPath";

// `altTextPromptLabel` stands in for the server's own English prompt on a
// logged alt-text turn.
const normalizeChatSessionLog = (
  prompts: ChatPrompt[] = [],
  altTextPromptLabel: string
) => {
  const promptMap: Record<string, any[]> = {};

  prompts.forEach((promptLog) => {
    // The server marks an alt-text turn by its metadata, not its wording.
    const metadata = promptLog.metadata;
    if (
      metadata &&
      typeof metadata === "object" &&
      "altText" in metadata &&
      typeof metadata.altText === "string" &&
      metadata.altText.trim() &&
      typeof metadata.fileZuid === "string" &&
      metadata.fileZuid
    ) {
      promptMap[promptLog.promptZuid] = [
        { type: "USER_INPUT", payload: { value: altTextPromptLabel } },
        {
          type: "ALT_TEXT_SAVED",
          payload: { value: metadata.altText, fileZuid: metadata.fileZuid },
        },
      ];
      return;
    }

    const parsedResponses = toChatResponses(promptLog.response);
    const images = promptLog.inputArtifacts
      ?.filter((artifact) => artifact.type === "image" && artifact.url)
      .map(({ url, fileZuid }) => ({ url, fileZuid }));

    promptMap[promptLog.promptZuid] = [
      {
        type: "USER_INPUT",
        payload: {
          value: promptLog.prompt,
          ...(!!images?.length && { images }),
        },
      },
      ...parsedResponses.map((parsedResponse: any) => ({
        ...parsedResponse,
        approval: promptLog.approval,
      })),
    ];
  });

  return promptMap;
};

const parseZUIDsFromPath = (pathname: string) => {
  // Matches /content/<modelZUID>/<itemZUID>[/meta|/seo] and
  // /blocks/<modelZUID>/<itemZUID>, with an optional trailing slash.
  const zuidMatch = pathname.match(
    /^\/(?:content|blocks)\/([^/]+)\/([^/]+)(?:\/(meta|seo))?\/?$/
  );

  return zuidMatch
    ? { modelZUID: zuidMatch[1], itemZUID: zuidMatch[2] }
    : { modelZUID: undefined, itemZUID: undefined };
};

export type AIDrawerProps = {
  onClose: () => void;
  open: boolean;
};
export const AIDrawer = ({ open, onClose }: AIDrawerProps) => {
  // Local Suspense boundary so lazy-loading the "shell" namespace shows a
  // fallback in the drawer area only, instead of blanking the whole shell.
  return (
    <Suspense
      fallback={<Box sx={{ height: "100%", backgroundColor: "grey.50" }} />}
    >
      <AIDrawerInner open={open} onClose={onClose} />
    </Suspense>
  );
};

const AIDrawerInner = ({ open, onClose }: AIDrawerProps) => {
  // Requesting the namespace here triggers its lazy load and suspends this
  // subtree until ready; child components use bare useTranslation() with
  // qualified keys (t("shell.key")) once it's in the store.
  const { t } = useTranslation("shell");
  const { pathname } = useLocation();
  const isInContentApp = isContentAppPath(pathname);
  const isInContentMeta = isContentMetaPath(pathname);
  const isInBlocks = isBlocksPath(pathname);
  const isInCodeApp = isCodeAppPath(pathname);
  const isEnabled = isAIDrawerSupportedPath(pathname);
  const user = useSelector((state: AppState) => state.user);
  const { data: roles } = useGetUsersRolesQuery(undefined, {
    skip: !isEnabled,
  });
  const { data: contentModels } = useGetContentModelsQuery(undefined, {
    skip: !isEnabled,
  });
  const [latestPromptZUIDs, setLatestPromptZUIDs] = useState<Set<string>>(
    new Set()
  );
  const { modelZUID, itemZUID } = parseZUIDsFromPath(pathname);
  const item = useSelector(
    (state: AppState) =>
      state.content[itemZUID] as ContentItemWithDirtyAndPublishing
  );

  const [activeChatZUID, setActiveChatZUID, removeActiveChatZUID] =
    useLocalStorage<string | undefined>("ai-drawer-chatZUID", undefined);
  const [responses, setResponses] = useState<Record<string, ChatResponse[]>>(
    {}
  );
  const [composerSeed, setComposerSeed] = useState("");

  const [selectedLanguage, setSelectedLanguage] = useState({
    label: "English (United States)",
    value: "en-US",
  });
  const [selectedTone, setSelectedTone] = useState({
    value: "Professional - Serious, formal, and authoritative",
    label: t("shell.toneNameProfessional"),
  });

  const [geminiGenerate, { isLoading, data: aiResponse, error: aiError }] =
    useGeminiGenerationMutation();
  const {
    data: chatSessionLog,
    currentData: currentChatSessionLog,
    isFetching: isFetchingChatSessionLog,
    isError: isChatSessionLogError,
  } = useGetChatSessionLogQuery(
    { chatZUID: activeChatZUID },
    {
      skip: !activeChatZUID || !open,
    }
  );
  // The hook's own `isLoading` stays false when switching sessions, since RTK
  // Query keeps the previous session's `data` visible until the new one
  // loads. `currentData` isn't sticky, so this is only true when we're
  // missing data for the session actually on screen right now.
  const isChatSessionLogUnresolved =
    isFetchingChatSessionLog && currentChatSessionLog === undefined;
  const dispatch = useDispatch();
  const { generate: generateAltText, isLoading: isGeneratingAltText } =
    useGenerateAltText();
  // The chat on screen now, for a reply that lands after the user left it.
  const activeChatZUIDRef = useRef(activeChatZUID);
  activeChatZUIDRef.current = activeChatZUID;
  const {
    data: chatSessions,
    isLoading: isLoadingChatSessions,
    isFetching: isFetchingChatSessions,
    refetch: refetchChatSessions,
  } = useGetChatSessionsQuery(undefined, { skip: !isEnabled });
  const [isStartingNewChat, setIsStartingNewChat] = useState(false);

  // A stored chat that no longer exists (or can't load) would show a broken
  // thread, so fall back to a new chat. Skipped while a live reply is landing,
  // since a brand new chat isn't in the sessions list yet.
  useEffect(() => {
    if (
      !activeChatZUID ||
      isLoadingChatSessions ||
      isFetchingChatSessions ||
      !chatSessions ||
      isAwaitingLiveResponseRef.current
    ) {
      return;
    }

    const isMissingSession = !chatSessions.some(
      (session) => session.chatZuid === activeChatZUID
    );

    if (!isMissingSession && !isChatSessionLogError) return;

    removeActiveChatZUID();
    setResponses({});
    setIsStartingNewChat(true);
  }, [
    activeChatZUID,
    chatSessions,
    isLoadingChatSessions,
    isFetchingChatSessions,
    isChatSessionLogError,
    removeActiveChatZUID,
  ]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  // Tracks whether the next chatSessionLog sync is the result of a prompt we
  // just sent live, vs. restoring history from opening/switching chats.
  const isAwaitingLiveResponseRef = useRef(false);
  // The chatZUID a prompt was fired against, for guarding the sync effect above.
  const requestedChatZUIDRef = useRef<string | undefined>(undefined);
  // Set when the user leaves the chat a prompt was fired from, so its late
  // response is ignored (ZUID equality can't tell abandoned new chats apart).
  const isRequestAbandonedRef = useRef(false);
  // A live prompt's response is already rendered optimistically, so don't show
  // the loading skeleton while its chatSessionLog fetch (e.g. for a brand new
  // chat) is still catching up in the background.
  const isLoadingChatSessionLog =
    isChatSessionLogUnresolved && !isAwaitingLiveResponseRef.current;

  const showChatThread =
    Boolean(activeChatZUID) ||
    isStartingNewChat ||
    (!isLoadingChatSessions && !chatSessions?.length);
  const hasOtherChatSessions = chatSessions?.length > 0;

  const drawerTitle = useMemo(() => {
    if (!showChatThread) {
      if (isInCodeApp) {
        const fileName = getRefRegistry()?.["code-editor"]?.context()?.fileName;
        return fileName ? `/${fileName.trim().replace(/^\/+/, "")}` : "";
      }

      if (isInContentApp || isInContentMeta || isInBlocks) {
        const model = contentModels?.find((model) => model.ZUID === modelZUID);
        const headerTitle =
          item?.web?.metaTitle || item?.web?.metaLinkText || "";

        return (
          (model?.type === "block"
            ? t("shell.blockItemTitleFormat", {
                model: model?.label,
                title: headerTitle,
              })
            : headerTitle) || ""
        );
      }

      return t("shell.aiAssistantBeta");
    }

    if (activeChatZUID) {
      const activeSession = chatSessions?.find(
        (session) => session.chatZuid === activeChatZUID
      );
      return activeSession?.title || t("shell.untitledChat");
    }

    return hasOtherChatSessions
      ? t("shell.newChat")
      : t("shell.aiAssistantBeta");
  }, [
    showChatThread,
    isInCodeApp,
    isInContentApp,
    isInContentMeta,
    isInBlocks,
    pathname,
    contentModels,
    modelZUID,
    item,
    activeChatZUID,
    chatSessions,
    hasOtherChatSessions,
    t,
  ]);

  const userRole = useMemo(
    () => roles?.find((role) => role.ZUID === user.ZUID),
    [roles, user.ZUID]
  );

  // Sync the active chat ZUID from the latest generation response only when that
  // response changes. This prevents restoring a cleared chat from stale mutation data.
  const handledAiResponseRef = useRef<typeof aiResponse>(undefined);
  useEffect(() => {
    if (!aiResponse?.chatZuid) return;
    // Handle each response once; re-runs from other deps would re-open a chat the user has since left.
    if (handledAiResponseRef.current === aiResponse) return;
    handledAiResponseRef.current = aiResponse;
    // Don't snap back if the user has since navigated away from the session this response was for.
    if (
      isRequestAbandonedRef.current ||
      activeChatZUID !== requestedChatZUIDRef.current
    )
      return;

    setActiveChatZUID((prev) =>
      prev === aiResponse.chatZuid ? prev : aiResponse.chatZuid
    );

    // A response can carry a chatZuid we don't have in the sessions cache yet
    // (a brand new chat). Refetch so it shows up in ChatHistory and the
    // drawer title can pick up its title.
    const isKnownSession = chatSessions?.some(
      (session) => session.chatZuid === aiResponse.chatZuid
    );
    if (!isKnownSession) {
      refetchChatSessions();
    }
  }, [
    aiResponse,
    activeChatZUID,
    setActiveChatZUID,
    chatSessions,
    refetchChatSessions,
  ]);

  // If the mutation fails, the chat-session-log sync effect never gets a
  // chance to clear this ref (it only runs on a successful response), so a
  // failed request would otherwise leak "awaiting live response" state into
  // whatever session the user switches to next.
  useEffect(() => {
    if (!aiError || isRequestAbandonedRef.current) return;

    isAwaitingLiveResponseRef.current = false;
    setResponses((prev) => ({
      ...prev,
      pendingPrompt: [
        ...(prev.pendingPrompt || []),
        {
          type: "ERROR",
          payload: { value: t("shell.errorGeneratingAiResponse") },
        },
      ],
    }));
  }, [aiError, t]);

  // Once a real chat is active, the "force new chat" override is no longer relevant
  useEffect(() => {
    if (activeChatZUID) setIsStartingNewChat(false);
  }, [activeChatZUID]);

  useEffect(() => {
    scrollToEnd(scrollContainerRef.current);
  }, [responses]);

  // Maps the chat session log to a normalized format for rendering
  useEffect(() => {
    if (!open || isChatSessionLogUnresolved) {
      return;
    }

    // The log failed to load for a live prompt; the effect below surfaces the
    // error, so keep the optimistic prompt instead of wiping it.
    if (isChatSessionLogError && isAwaitingLiveResponseRef.current) {
      return;
    }

    const restoredResponses = chatSessionLog?.prompts?.length
      ? normalizeChatSessionLog(
          [...chatSessionLog?.prompts],
          t("shell.generateAltText")
        )
      : {};

    // Only animate/auto-apply prompts that just arrived from a live model
    // call. Opening or switching to a chat (or the initial mount) also
    // surfaces prompts we haven't rendered before, but that's restored
    // history, not a fresh response, so it shouldn't animate. `responses`
    // is read here as a snapshot of what's currently rendered, not as a
    // dependency, since this effect should only react to session changes.
    if (isAwaitingLiveResponseRef.current) {
      const knownPromptZUIDs = new Set(Object.keys(responses));
      const newPromptZUIDs = Object.keys(restoredResponses).filter(
        (promptZUID) => !knownPromptZUIDs.has(promptZUID)
      );
      setLatestPromptZUIDs(new Set(newPromptZUIDs));
      isAwaitingLiveResponseRef.current = false;
    } else {
      setLatestPromptZUIDs(new Set());
    }

    setResponses(restoredResponses);
  }, [
    open,
    isChatSessionLogUnresolved,
    isChatSessionLogError,
    chatSessionLog,
    activeChatZUID,
  ]);

  // The mutation can succeed without the response ever becoming visible
  // (no chatZuid returned for a new chat, or the session log fails to load).
  useEffect(() => {
    if (!isAwaitingLiveResponseRef.current || isRequestAbandonedRef.current) {
      return;
    }

    const isMissingChatZUID =
      Boolean(aiResponse) &&
      !aiResponse.chatZuid &&
      !requestedChatZUIDRef.current;
    if (!isMissingChatZUID && !isChatSessionLogError) return;

    isAwaitingLiveResponseRef.current = false;
    setResponses((prev) => ({
      ...prev,
      pendingPrompt: [
        ...(prev.pendingPrompt || []),
        {
          type: "ERROR",
          payload: { value: t("shell.errorGeneratingAiResponse") },
        },
      ],
    }));
  }, [aiResponse, isChatSessionLogError, t]);

  const handlePrompt = useCallback(
    (newPrompt: string, images?: PromptImage[]) => {
      if (!newPrompt?.trim() || !userRole?.role?.ZUID) {
        return false;
      }

      const trimmedPrompt = newPrompt.trim();

      isAwaitingLiveResponseRef.current = true;
      requestedChatZUIDRef.current = activeChatZUID;
      isRequestAbandonedRef.current = false;
      geminiGenerate(
        buildPromptRequest({
          prompt: trimmedPrompt,
          tone: selectedTone.value,
          language: selectedLanguage.value,
          modelZUID,
          itemZUID,
          roleZUID: userRole.role.ZUID,
          chatZUID: activeChatZUID,
          imageFileZUIDs: toImageFileZUIDs(images),
        })
      );
      setResponses((prev) => ({
        ...prev,
        pendingPrompt: [
          {
            type: "USER_INPUT",
            payload: {
              value: trimmedPrompt,
              ...(!!images?.length && { images }),
            },
          },
        ],
      }));
      setComposerSeed("");
      return true;
    },
    [
      geminiGenerate,
      itemZUID,
      modelZUID,
      selectedLanguage.value,
      selectedTone.value,
      activeChatZUID,
      userRole,
    ]
  );

  const handleGenerateSuggestions = useCallback(
    (sourcePrompt: string) => {
      if (!activeChatZUID && !userRole?.role?.ZUID) return;

      const normalizedPrompt = sourcePrompt ? sourcePrompt.trim() : "";
      const promptValue = normalizedPrompt
        ? t("shell.generateSuggestionsPrompt", { prompt: normalizedPrompt })
        : t("shell.generateSuggestionsDefaultPrompt");

      isAwaitingLiveResponseRef.current = true;
      requestedChatZUIDRef.current = activeChatZUID;
      isRequestAbandonedRef.current = false;
      geminiGenerate(
        buildSuggestionsRequest({
          prompt: promptValue,
          chatZUID: activeChatZUID,
          roleZUID: userRole?.role?.ZUID,
        })
      );
      setResponses((prev) => ({
        ...prev,
        pendingPrompt: [
          {
            type: "USER_INPUT",
            payload: {
              value: promptValue,
            },
          },
        ],
      }));
      setComposerSeed("");
    },
    [geminiGenerate, activeChatZUID, userRole, t]
  );

  // Shown locally at once. When the server logged the turn, a refetch then
  // replaces the transcript with its copy; if the refetch fails, the local
  // turn stays.
  const handleGenerateAltText = useCallback(
    async (fileZuid: string, prompt: string) => {
      const chatZUID = activeChatZUID;
      const result = await generateAltText({
        fileZuid,
        context: prompt,
        chatZuid: chatZUID,
      });
      if (activeChatZUIDRef.current !== chatZUID) return;

      setResponses((prev) => ({
        ...prev,
        [`alt-${Date.now()}`]: [
          {
            type: "USER_INPUT",
            payload: { value: t("shell.generateAltText") },
          },
          toAltTextEntry(result, fileZuid),
        ],
      }));

      if (result.ok && chatZUID && !result.chatError) {
        dispatch(
          mcpApi.util.invalidateTags([{ type: "ChatSessionLog", id: chatZUID }])
        );
      }
    },
    [dispatch, generateAltText, activeChatZUID, t]
  );

  // Resets the live-response flag too, so it can't leak into the next session
  // opened and make its restored prompts look freshly arrived (auto-apply).
  const abandonRequest = useCallback(() => {
    isAwaitingLiveResponseRef.current = false;
    isRequestAbandonedRef.current = true;
  }, []);

  const handleSelectChatSession = useCallback(
    (chatZUID: string) => {
      abandonRequest();
      setResponses({});
      setComposerSeed("");
      setActiveChatZUID(chatZUID);
    },
    [abandonRequest, setActiveChatZUID]
  );

  const handleStartNewChat = useCallback(() => {
    abandonRequest();
    setResponses({});
    setComposerSeed("");
    setIsStartingNewChat(true);
  }, [abandonRequest]);

  const handleClearChat = useCallback(() => {
    abandonRequest();
    removeActiveChatZUID();
    setResponses({});
  }, [abandonRequest, removeActiveChatZUID]);

  const handleBackToHistory = useCallback(() => {
    abandonRequest();
    removeActiveChatZUID();
    setResponses({});
    setComposerSeed("");
    setIsStartingNewChat(false);
  }, [abandonRequest, removeActiveChatZUID]);

  if (!isEnabled) return <></>;

  return (
    <Paper
      elevation={8}
      sx={{
        display: "flex",
        flexDirection: "column",
        minWidth: 300,
        maxWidth: 300,
        boxSizing: "border-box",
        position: "relative",
        overflow: "hidden",
        bgcolor: "background.paper",
        zIndex: (theme) => theme.zIndex.speedDial + 1,
        borderRadius: 0,
      }}
    >
      <Box
        data-cy="AIDrawerEnabled"
        display="flex"
        alignItems="center"
        justifyContent="space-between"
        height={52}
        px={2}
        py={1.25}
        borderBottom={1}
        borderColor="divider"
      >
        <Box display="flex" alignItems="center" gap={1} minWidth={0}>
          {showChatThread && hasOtherChatSessions && (
            <IconButton
              size="small"
              data-cy="AIDrawerBackButton"
              data-amp-track-id="ai-drawer-back-button"
              onClick={handleBackToHistory}
            >
              <ArrowBackRoundedIcon fontSize="small" />
            </IconButton>
          )}
          {isLoadingChatSessionLog ? (
            <Skeleton
              data-cy="AIDrawerTitleSkeleton"
              variant="rounded"
              width={140}
              height={20}
            />
          ) : (
            <Typography
              variant="body2"
              fontWeight={500}
              sx={{
                display: "-webkit-box",
                WebkitLineClamp: "2",
                WebkitBoxOrient: "vertical",
                wordBreak: "break-word",
                wordWrap: "break-word",
                hyphens: "auto",
                overflow: "hidden",
              }}
            >
              {drawerTitle}
            </Typography>
          )}
        </Box>

        <IconButton
          size="small"
          data-amp-track-id="ai-drawer-close-button"
          onClick={() => {
            onClose();
          }}
        >
          <CloseIcon fontSize="medium" />
        </IconButton>
      </Box>
      {showChatThread ? (
        <ChatThread
          showInstructions
          responses={responses}
          latestPromptZUIDs={latestPromptZUIDs}
          isInCodeApp={isInCodeApp}
          isLoading={isLoading || isGeneratingAltText}
          isLoadingChatSessionLog={isLoadingChatSessionLog}
          onClearChat={handleClearChat}
          composerSeed={composerSeed}
          setComposerSeed={setComposerSeed}
          selectedLanguage={selectedLanguage}
          setSelectedLanguage={setSelectedLanguage}
          selectedTone={selectedTone}
          setSelectedTone={setSelectedTone}
          handlePrompt={handlePrompt}
          handleGenerateSuggestions={handleGenerateSuggestions}
          scrollContainerRef={scrollContainerRef}
          onGenerateAltText={handleGenerateAltText}
        />
      ) : (
        <ChatHistory
          sessions={chatSessions ?? []}
          isLoading={isLoadingChatSessions}
          onSelectSession={handleSelectChatSession}
          onNewChat={handleStartNewChat}
        />
      )}
    </Paper>
  );
};
