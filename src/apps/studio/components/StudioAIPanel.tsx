import { Box, Button, Drawer, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { AutoFixHighRounded } from "@mui/icons-material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { shallowEqual, useSelector } from "react-redux";
import {
  useGeminiGenerationMutation,
  useUpdatePromptApprovalStatusMutation,
} from "shell/services/mcp";
import { useGetUsersRolesQuery } from "shell/services/accounts";
import { GeminiResponse } from "shell/services/types";
import { AppState } from "shell/store/types";
import {
  ChatResponse,
  ChatThread,
  GENERATED_IMAGE_REF_KEY,
  TONE_VALUES,
  scrollToEnd,
} from "shell/components/AIDrawer/ChatThread";
import { toChatResponses } from "shell/components/AIDrawer/parseResponse";
import {
  AiSelection,
  buildPromptRequest,
  buildSuggestionsRequest,
} from "shell/components/AIDrawer/promptRequest";
import { useApplySetValue } from "shell/components/AIDrawer/useApplySetValue";
import {
  PromptImage,
  toImageFileZUIDs,
} from "shell/components/AIDrawer/attachments";
import {
  toAltTextEntry,
  useGenerateAltText,
} from "shell/components/AIDrawer/useGenerateAltText";
import { getRefRegistry } from "../../../engine/refRegistry";
import { countLineChanges } from "../../../utility/countLineChanges";

type StudioAIPanelProps = {
  onClose: () => void;
  pageModelZUID: string;
  pageItemZUID: string;
  drawerWidth: number;
  // The last staged AI change dropped without a save, and whose page it was.
  lastDiscard: { id: number; pageItemZUID: string } | null;
} & StudioAIPageContext &
  StudioAITurnCallbacks;

// What a turn needs from the page beyond its ZUIDs.
type StudioAIPageContext = {
  // The page model's image fields an image reply may target. Applied only on
  // Apply, unlike code edits.
  imageFieldNames: string[];
  // The canvas element the prompt is about, read when it is sent.
  getSelection: () => AiSelection | undefined;
};

// How Studio's undo history hears about a turn: whether a request is in
// flight, the bracket around applying a reply's actions, and the one around
// an image's Apply, which is not an AI turn: undoing it keeps the session.
type StudioAITurnCallbacks = {
  onRequestPendingChange?: (pending: boolean) => void;
  onBeforeReplyApplied?: () => void;
  onAfterReplyApplied?: () => void;
  onBeforeImageApplied?: () => void;
  onAfterImageApplied?: () => void;
};

type StudioChat = {
  responses: Record<string, ChatResponse[]>;
  // The server session the first turn created, reused until a discard.
  chatZUID?: string;
  // The discard this transcript already notes.
  noticeId?: number;
  // Bumped by Clear: a reply to a turn sent before it is dropped.
  clears: number;
  // How the open panel adds to this transcript; unset while it is closed.
  append?: (turnZUID: string, entries: ChatResponse[]) => void;
};

// Every page shares the /studio pathname, so transcripts are keyed by page
// item, and kept in memory only: a staged change does not survive a reload,
// so its summaries must not. The server logs each turn too, but that session
// is never restored here, since it would show edits that were discarded.
const studioChats = new Map<string, StudioChat>();
let turnSeq = 0;

// The model replays a session's earlier turns, discarded edits included.
export const endStudioChatSession = (pageItemZUID: string) => {
  const chat = studioChats.get(pageItemZUID);
  if (chat) chat.chatZUID = undefined;
};

// Adds to a page's transcript whether or not its panel is open now.
const appendToChat = (
  chat: StudioChat,
  turnZUID: string,
  entries: ChatResponse[]
) => {
  if (chat.append) {
    chat.append(turnZUID, entries);
    return;
  }
  chat.responses = {
    ...chat.responses,
    [turnZUID]: [...(chat.responses[turnZUID] || []), ...entries],
  };
};

// Takes the inspector's column.
export const StudioAIPanel = ({
  onClose,
  pageModelZUID,
  pageItemZUID,
  drawerWidth,
  lastDiscard,
  imageFieldNames,
  getSelection,
  onRequestPendingChange,
  onBeforeReplyApplied,
  onAfterReplyApplied,
  onBeforeImageApplied,
  onAfterImageApplied,
}: StudioAIPanelProps) => {
  const { t } = useTranslation();

  return (
    <Drawer
      data-cy="StudioAIPanel"
      variant="permanent"
      anchor="right"
      PaperProps={{
        sx: {
          overflow: "hidden",
          position: "relative",
          width: drawerWidth,
          boxSizing: "border-box",
          borderLeft: (theme) => `1px solid ${theme.palette.border}`,
          backgroundColor: (theme) => theme.palette.grey[50],
        },
      }}
    >
      <Box height="100%" display="flex" flexDirection="column">
        <Box
          display="flex"
          alignItems="center"
          justifyContent="space-between"
          height={52}
          px={2}
          py={1.25}
          borderBottom={1}
          borderColor="divider"
        >
          <Typography variant="body2" fontWeight={500}>
            {t("content.studioAiAssistantTitle")}
          </Typography>
          <IconButton
            data-cy="StudioAIPanelClose"
            size="small"
            onClick={onClose}
          >
            <CloseIcon fontSize="medium" />
          </IconButton>
        </Box>
        <StudioAIChat
          key={pageItemZUID}
          pageModelZUID={pageModelZUID}
          pageItemZUID={pageItemZUID}
          discardId={
            lastDiscard?.pageItemZUID === pageItemZUID
              ? lastDiscard.id
              : undefined
          }
          imageFieldNames={imageFieldNames}
          getSelection={getSelection}
          onRequestPendingChange={onRequestPendingChange}
          onBeforeReplyApplied={onBeforeReplyApplied}
          onAfterReplyApplied={onAfterReplyApplied}
          onBeforeImageApplied={onBeforeImageApplied}
          onAfterImageApplied={onAfterImageApplied}
        />
      </Box>
    </Drawer>
  );
};

type StudioAIChatProps = {
  pageModelZUID: string;
  pageItemZUID: string;
  discardId?: number;
} & StudioAIPageContext &
  StudioAITurnCallbacks;

// One page's transcript. A SET_VALUE is applied on arrival, and an applied
// `code-editor` edit shows as its line counts, not the whole file. An image
// for a page image field waits for Apply; one with no field is only shown.
const StudioAIChat = ({
  pageModelZUID,
  pageItemZUID,
  discardId,
  imageFieldNames,
  getSelection,
  onRequestPendingChange,
  onBeforeReplyApplied,
  onAfterReplyApplied,
  onBeforeImageApplied,
  onAfterImageApplied,
}: StudioAIChatProps) => {
  const { t } = useTranslation();
  const applySetValue = useApplySetValue();
  const user = useSelector((state: AppState) => state.user);
  const { data: roles } = useGetUsersRolesQuery();
  const roleZUID = roles?.find((role) => role.ZUID === user.ZUID)?.role?.ZUID;
  const [geminiGenerate, { isLoading }] = useGeminiGenerationMutation();
  const { generate: generateAltText, isLoading: isGeneratingAltText } =
    useGenerateAltText();
  // A reply that lands after this unmounts is not applied, so a request only
  // counts as pending while the chat is open.
  useEffect(() => {
    onRequestPendingChange?.(isLoading);
    return () => onRequestPendingChange?.(false);
  }, [isLoading, onRequestPendingChange]);
  // Never called: Studio's Apply goes through onManualApply, and a Studio
  // turn has no server prompt ZUID to approve.
  const [updatePromptApprovalStatus] = useUpdatePromptApprovalStatusMutation();

  // Fixed per mount: the panel remounts when the page changes.
  const [chat] = useState<StudioChat>(() => {
    const existing = studioChats.get(pageItemZUID);
    if (existing) return existing;
    // A discard from before the transcript existed is not its news.
    const created: StudioChat = {
      responses: {},
      noticeId: discardId,
      clears: 0,
    };
    studioChats.set(pageItemZUID, created);
    return created;
  });
  const [responses, setResponses] = useState(chat.responses);
  const [latestPromptZUIDs, setLatestPromptZUIDs] = useState<Set<string>>(
    new Set()
  );
  const [composerSeed, setComposerSeed] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState({
    label: "English (United States)",
    value: "en-US",
  });
  const [selectedTone, setSelectedTone] = useState<{
    label: string;
    value: string;
  }>({
    value: TONE_VALUES.professional,
    label: t("shell.toneNameProfessional"),
  });
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  // False once this panel closes or moves to another page. A reply that
  // lands after that is not applied to whatever is open now.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    chat.responses = responses;
    if (Object.keys(responses).length) {
      scrollToEnd(scrollContainerRef.current);
    }
  }, [chat, responses]);

  // Read through `chat` so the effect stays idempotent when StrictMode runs
  // it twice.
  useEffect(() => {
    if (discardId === undefined || discardId === chat.noticeId) return;
    chat.noticeId = discardId;
    setResponses((prev) => ({
      ...prev,
      [`notice-${discardId}`]: [
        {
          type: "NOTICE",
          payload: { value: t("content.studioAiChangesDiscarded") },
        },
      ],
    }));
  }, [chat, discardId, t]);

  const appendToTurn = useCallback(
    (turnZUID: string, entries: ChatResponse[]) =>
      setResponses((prev) => ({
        ...prev,
        [turnZUID]: [...(prev[turnZUID] || []), ...entries],
      })),
    []
  );
  useEffect(() => {
    chat.append = appendToTurn;
    return () => {
      if (chat.append === appendToTurn) chat.append = undefined;
    };
  }, [chat, appendToTurn]);

  // Entries left for Apply, or only shown: never applied on arrival.
  const isHeld = useCallback(
    (entry: ChatResponse) =>
      entry.type === "SET_VALUE" &&
      (entry.payload.refKey === GENERATED_IMAGE_REF_KEY ||
        imageFieldNames.includes(entry.payload.refKey)),
    [imageFieldNames]
  );

  const handleReply = useCallback(
    (turnZUID: string, reply: GeminiResponse) => {
      // No reply at all is a failure the user should see.
      const parsed: ChatResponse[] =
        reply.data == null
          ? [
              {
                type: "ERROR",
                payload: { value: t("shell.errorParsingAiResponse") },
              },
            ]
          : toChatResponses(reply.data);
      // Everything this reply applies is one undo step.
      onBeforeReplyApplied?.();
      const refused = new Set(
        parsed.filter(
          (entry) =>
            entry.type === "SET_VALUE" &&
            !isHeld(entry) &&
            getRefRegistry()[entry.payload.refKey]?.handle?.accepts?.(
              entry.payload.value
            ) === false
        )
      );
      // A SYSTEM_OUTPUT is the edit's summary; line counts are the fallback.
      // A refused edit drops it: it describes a change that was not made.
      const hasDescription =
        !refused.size &&
        parsed.some(
          (entry) =>
            entry.type === "SYSTEM_OUTPUT" && !!entry.payload.value?.trim()
        );
      const entries = parsed.flatMap((entry): ChatResponse[] => {
        if (entry.type === "SYSTEM_OUTPUT" && refused.size) return [];
        if (entry.type !== "SET_VALUE" || isHeld(entry)) return [entry];
        const { refKey, value } = entry.payload;

        // Said in the transcript, not as applySetValue's toast.
        if (refused.has(entry)) {
          return [
            {
              type: "NOTICE",
              payload: { value: t("shell.aiApplyNotPageCode") },
            },
          ];
        }

        // Read before the action applies: the handle replaces the file.
        const codeEditor =
          refKey === "code-editor"
            ? getRefRegistry()["code-editor"]?.context?.()
            : null;
        if (!applySetValue(refKey, value) || !codeEditor) return [entry];
        if (!value.trim() || hasDescription) return [];

        return [
          {
            type: "CODE_EDIT",
            payload: {
              fileName: codeEditor.fileName,
              ...countLineChanges(codeEditor.code || "", value),
            },
          },
        ];
      });

      onAfterReplyApplied?.();

      appendToTurn(turnZUID, entries);
      setLatestPromptZUIDs(new Set([turnZUID]));
    },
    [
      applySetValue,
      appendToTurn,
      isHeld,
      onAfterReplyApplied,
      onBeforeReplyApplied,
      t,
    ]
  );

  // Apply on a page image field: one undo step, made inside the step rather
  // than queued past its end.
  const handleManualApply = useCallback(
    (response: ChatResponse) => {
      if (response.type !== "SET_VALUE") return;
      const { refKey, value, url } = response.payload;
      onBeforeImageApplied?.();
      try {
        applySetValue(refKey, value, {
          immediate: true,
          url: typeof url === "string" ? url : undefined,
        });
      } finally {
        onAfterImageApplied?.();
      }
    },
    [applySetValue, onAfterImageApplied, onBeforeImageApplied]
  );
  const manualApplyFor = useCallback(
    (response: ChatResponse) =>
      response.type === "SET_VALUE" &&
      imageFieldNames.includes(response.payload.refKey) &&
      /^3-/.test(response.payload.value),
    [imageFieldNames]
  );

  // Apply is off while its field holds that file, so a Cancel or an undo
  // offers it again.
  const imageFieldValues = useSelector(
    (state: AppState) =>
      imageFieldNames.map(
        (name) => state.content?.[pageItemZUID]?.data?.[name] as unknown
      ),
    shallowEqual
  );
  const shownResponses = useMemo(() => {
    const isApplied = (entry: ChatResponse) =>
      entry.type === "SET_VALUE" &&
      imageFieldValues[imageFieldNames.indexOf(entry.payload.refKey)] ===
        entry.payload.value;
    return Object.fromEntries(
      Object.entries(responses).map(([turnZUID, entries]) => [
        turnZUID,
        entries.map((entry) =>
          manualApplyFor(entry)
            ? { ...entry, approval: isApplied(entry) ? "1" : undefined }
            : entry
        ),
      ])
    );
  }, [imageFieldNames, imageFieldValues, manualApplyFor, responses]);

  const renderGeneratedValueFooter = useCallback(
    (response: Extract<ChatResponse, { type: "SET_VALUE" }>) =>
      manualApplyFor(response) ? (
        <Button
          data-cy="AIDrawerSetValue"
          variant="contained"
          sx={{ mt: 1.25 }}
          disabled={response.approval === "1"}
          onClick={() => handleManualApply(response)}
          startIcon={<AutoFixHighRounded fontSize="small" />}
        >
          {t("shell.applyAiSuggestion")}
        </Button>
      ) : (
        <></>
      ),
    [handleManualApply, manualApplyFor, t]
  );

  const sendTurn = useCallback(
    (prompt: string, body: Record<string, unknown>, images?: PromptImage[]) => {
      const turnZUID = `turn-${++turnSeq}`;
      const clears = chat.clears;
      const sessionZUID = chat.chatZUID;
      const failed: ChatResponse = {
        type: "ERROR",
        payload: { value: t("shell.errorGeneratingAiResponse") },
      };
      appendToTurn(turnZUID, [
        {
          type: "USER_INPUT",
          payload: { value: prompt, ...(!!images?.length && { images }) },
        },
      ]);
      setComposerSeed("");
      geminiGenerate(body)
        .unwrap()
        .then((reply) => {
          if (clears !== chat.clears) return;
          // Kept even if the panel closed meanwhile, but not past a discard:
          // that ended the session this turn was sent in.
          if (reply.chatZuid && chat.chatZUID === sessionZUID) {
            chat.chatZUID = reply.chatZuid;
          }
          if (isMountedRef.current) {
            handleReply(turnZUID, reply);
            return;
          }
          // Closed or moved to another page: the edit is not applied.
          appendToChat(chat, turnZUID, [failed]);
        })
        .catch(() => {
          if (clears !== chat.clears) return;
          appendToChat(chat, turnZUID, [failed]);
        });
    },
    [chat, geminiGenerate, handleReply, appendToTurn, t]
  );

  const handlePrompt = useCallback(
    (newPrompt: string, images?: PromptImage[]) => {
      if (!newPrompt?.trim() || !roleZUID) return false;

      const prompt = newPrompt.trim();
      sendTurn(
        prompt,
        buildPromptRequest({
          prompt,
          tone: selectedTone.value,
          language: selectedLanguage.value,
          modelZUID: pageModelZUID,
          itemZUID: pageItemZUID,
          roleZUID,
          chatZUID: chat.chatZUID,
          imageFileZUIDs: toImageFileZUIDs(images),
          selection: getSelection(),
        }),
        images
      );
      return true;
    },
    [
      chat,
      getSelection,
      sendTurn,
      roleZUID,
      selectedTone.value,
      selectedLanguage.value,
      pageModelZUID,
      pageItemZUID,
    ]
  );

  const handleGenerateSuggestions = useCallback(
    (sourcePrompt: string) => {
      if (!chat.chatZUID && !roleZUID) return;

      const normalizedPrompt = sourcePrompt ? sourcePrompt.trim() : "";
      const prompt = normalizedPrompt
        ? t("shell.generateSuggestionsPrompt", { prompt: normalizedPrompt })
        : t("shell.generateSuggestionsDefaultPrompt");
      sendTurn(
        prompt,
        buildSuggestionsRequest({ prompt, chatZUID: chat.chatZUID, roleZUID })
      );
    },
    [chat, sendTurn, roleZUID, t]
  );

  // Logged to the current server session, but never adopts one: a session
  // starts with a prompt turn, and a discard must still end it.
  const handleGenerateAltText = useCallback(
    async (fileZuid: string, prompt: string) => {
      const turnZUID = `turn-${++turnSeq}`;
      const clears = chat.clears;
      appendToTurn(turnZUID, [
        { type: "USER_INPUT", payload: { value: t("shell.generateAltText") } },
      ]);
      const result = await generateAltText({
        fileZuid,
        context: prompt,
        chatZuid: chat.chatZUID,
      });
      if (clears !== chat.clears) return;
      appendToChat(chat, turnZUID, [toAltTextEntry(result, fileZuid)]);
    },
    [chat, appendToTurn, generateAltText, t]
  );

  // The next turn starts a new server session.
  const handleClearChat = useCallback(() => {
    chat.clears++;
    chat.chatZUID = undefined;
    setResponses({});
    setComposerSeed("");
  }, [chat]);

  return (
    <ChatThread
      responses={shownResponses}
      setResponses={setResponses}
      latestPromptZUIDs={latestPromptZUIDs}
      autoApply
      // The switch is hidden, so nothing calls it.
      setAutoApply={() => {}}
      hideAutoApply
      manualApplyFor={manualApplyFor}
      renderGeneratedValueFooter={renderGeneratedValueFooter}
      isInCodeApp={false}
      isLoading={isLoading || isGeneratingAltText}
      isLoadingChatSessionLog={false}
      urlChatZUID={chat.chatZUID}
      onClearChat={handleClearChat}
      updatePromptApprovalStatus={updatePromptApprovalStatus}
      composerSeed={composerSeed}
      setComposerSeed={setComposerSeed}
      selectedLanguage={selectedLanguage}
      setSelectedLanguage={setSelectedLanguage}
      selectedTone={selectedTone}
      setSelectedTone={setSelectedTone}
      handlePrompt={handlePrompt}
      handleGenerateSuggestions={handleGenerateSuggestions}
      scrollContainerRef={scrollContainerRef}
      placeholder={t("content.studioAiPlaceholder")}
      onGenerateAltText={handleGenerateAltText}
    />
  );
};
