# AI Drawer enhancement: spec

Working notes for making the main AI drawer global. Start with "Start here", then work the change list top to bottom.

## Start here

- Worktree: `/mnt/data/Developer/zesty/worktrees/manager-ui/clean-stag/manager-ui`. Branch: `feat/4356-global-ai-drawer` (PRs target `dev`; commit and PR titles follow `[Area] - Description`, e.g. `[Shell] - ...`). Progress is tracked in the change list.
- This file is untracked and must never be committed or pushed.
- Everything in Goal and Decisions is confirmed with product and the user. Don't re-ask. If something truly isn't covered, ask the user.
- Do the change list in order. Each unchecked item is one commit-sized step. Tick it here when done.
- Make code changes only when the user says to start. Commit and push only when asked (the user reviews first, then says to push; the spec stays out of it).
- Studio's behavior must not change. Refactors are fine, functional changes are not.
- Pronouns: use they/them for anyone whose pronouns aren't stated.
- Repo rules: i18next for any new copy across all 6 locales, a `data-cy` on every interactive element, no new patterns that aren't already used in the repo (for example no default-value constants for RTK Query data; use optional chaining like the rest of the code). Cypress is the only test surface. Don't create unit tests.
- Line numbers below are approximate. Re-read the files before editing.

## Goal

Make the main AI drawer (`src/shell/components/AIDrawer/`) usable everywhere, not just in the Content editor.

- The drawer and its toggle work on every route except Studio, which has its own panel.
- Chat history shows all sessions regardless of the current page.
- The open session stays on screen across pages until the user closes it (back-to-history or clear-chat) or starts a new session.
- The main drawer has no Apply button and no auto-apply toggle. Replies are never auto-applied.
- Replies gain an `instruction` property telling the user what to do with the response. It renders in the main drawer only, in the same chat bubble as the response, as plain text on a new line after it.
- Studio's AI panel keeps its current behavior, including its Apply button.

## Background: how the drawer worked before this change

This describes the code as it was before the change list. The change list is the source of truth for what is done, and the code wins if the two disagree.

- The drawer was enabled only for content, content meta, blocks and code file paths. `src/utility/isAIDrawerSupportedPath.ts` was an allow-list of those patterns, used by `GlobalTopbar` (toggle visibility) and `AIDrawer/index.tsx` (`isEnabled`: returns `<></>` and skips the roles, content-models and chat-sessions queries when false). `isContentAppPath`, `isContentMetaPath`, `isBlocksPath` and `isCodeAppPath` also drive the drawer title and context.
- Chat history was filtered to the current page: `relevantChatSessions` in `AIDrawer/index.tsx` kept sessions where `session.referer === window.location.href`, and fed `ChatHistory`, the auto-select effect, `showChatThread`, `hasOtherChatSessions` and `drawerTitle`.
- Studio reuses the drawer's pieces in `src/apps/studio/components/StudioAIPanel.tsx`: `ChatThread`, `parseResponse` (`toChatResponses`), `promptRequest`, `useApplySetValue`, `attachments`, `useGenerateAltText`. `src/apps/studio/utils/aiSelection.ts` imports the `AiSelection` type.
- `ChatThread.tsx` renders every response type. The `SET_VALUE` branch (the last one, ~lines 466-556) shows the `refKey` label, then `GeneratedImage` for a value starting with `3-` or `AnimatedText` otherwise, then the Apply button (`data-cy="AIDrawerSetValue"`). `showApply` is `SET_VALUE && refKey !== GENERATED_IMAGE_REF_KEY && (!autoApply || manualApplyFor?.(response))`. Apply either calls `onManualApply` (Studio) or the drawer's own path (`applySetValue`, `updatePromptApprovalStatus`, optimistic `setResponses`).
- The auto-apply switch (`AIDrawerAutoApplyToggle`) sits in `ChatThread`'s settings `Collapse` behind `!hideAutoApply`.
- Main drawer: `autoApply` state defaults to `false`. An effect in `AIDrawer/index.tsx` (~lines 390-466) applies replies on arrival when it is on.
- Studio passes `autoApply` always on, `setAutoApply={() => {}}`, `hideAutoApply`, `manualApplyFor`, `onManualApply={handleManualApply}`, `urlChatZUID`, `setResponses` and `updatePromptApprovalStatus` (never called). `manualApplyFor` in Studio is `SET_VALUE && imageFieldNames.includes(refKey) && /^3-/.test(value)`, and `shownResponses` sets `approval: "1"` on entries whose field already holds the file, which disables Apply. Studio's replies otherwise apply on arrival in `handleReply`.
- Active chat storage: `urlChatZUID` is in `useLocalStorage` under the per-path key `ai-drawer-${pathname}-chatZUID` (`AIDrawer/index.tsx`, ~lines 159-162). An auto-select effect (~lines 218-250) fills it from the most recent session when the current path has none. A "known session" effect guarded by `handledAiResponseRef` syncs the ID from each generation response and refetches sessions for a new chat; keep that guard intact. `Shell.tsx` mounts `<AIDrawer key={pathname}>`, so component state resets on every navigation and only localStorage persists.

## Decisions

1. **Don't fork `ChatThread`.** The composer, attachments, settings, suggestion and alt-text chips, loading state and scrolling are shared. The hosts differ only in what sits under a `SET_VALUE` reply.
2. **Extract the `SET_VALUE` row** into `AIDrawer/GeneratedValue.tsx` (refKey label, value or `GeneratedImage`, footer slot).
3. **One slot prop on `ChatThread`:** `renderGeneratedValueFooter?: (response, promptZUID) => ReactNode`, which only Studio uses (its Apply button). Instructions are not a slot: `ChatThread` renders them itself behind a `showInstructions` boolean.
   - Studio's footer is its existing Apply button.
   - The main drawer has no footer slot; it passes `showInstructions` (step 5).
4. **`instruction?: string`** (singular, per the backend) is added to `ChatResponse` beside `payload`, and carried through `parseResponse.ts`. Studio shares `toChatResponses`, so it receives the field and ignores it. The text comes from the server, so it is not translated.
5. **One stored session key,** `ai-drawer-chatZUID`. It is cleared only by the existing back-to-history and clear-chat actions, and replaced when a new session starts. No fallback to the latest session.
6. **The topbar `Brain` button stays as is** (no open state, new icon or tooltip). It already hides on Studio via `isAIDrawerSupportedPath`.

## Change list

- [x] **1. Remove the route gate.** `isAIDrawerSupportedPath` means "not Studio" (Studio keeps its own panel) and is used by `GlobalTopbar`, `AIDrawer/index.tsx` and `Shell.tsx`. `Shell.tsx` needs it so a stored "open" flag doesn't reserve space on Studio. The Cypress availability specs were updated for this, and the loading-state history test now stubs `GET **/chats`.
- [x] **2. Remove the `referer` filter from chat sessions.** `relevantChatSessions` is gone, so history, `showChatThread`, `hasOtherChatSessions` and `drawerTitle` use all sessions. `chatSessions` from `useGetChatSessionsQuery` has no default (`data` is `undefined` while loading, and RTK Query 1.9.7 has no default-data option), so the code uses `chatSessions?.` and `chatSessions ?? []` for `ChatHistory`. Keep that style rather than adding a default constant.
- [x] **3. Extract `GeneratedValue` and add the slot, with Studio's footer, in one step.** They can't land separately: moving Apply out of `ChatThread` would leave Studio without its button.
  - New `AIDrawer/GeneratedValue.tsx` takes the `SET_VALUE` row from `ChatThread` (label, `GeneratedImage` or `AnimatedText`, the `maxWidth` rule) and a `footer?: ReactNode`. `ChatThread` renders it and passes `renderGeneratedValueFooter?.(response, promptZUID)`.
  - Studio's footer is the existing button, unchanged: `data-cy="AIDrawerSetValue"`, `variant="contained"`, `mt: 1.25`, `startIcon` `AutoFixHighRounded`, label `t("shell.applyAiSuggestion")`, `disabled={response.approval === "1"}`, `onClick` calling `handleManualApply(response)`. Render it only where `manualApplyFor(response)` is true, which is when Studio's Apply shows today.
  - Remove the old Apply button and `showApply` from `ChatThread`. The main drawer shows no footer until step 5.
  - Check: Studio Apply looks and behaves as before.
- [x] **4. Add `instruction` to `ChatResponse` and `parseResponse.ts`.** The backend sends a singular `instruction` string as a sibling of `payload` on the action entry (not inside it, confirmed against real replies), on `SET_VALUE` and `NAVIGATE`. It is on the shared `ChatResponse` wrapper next to `approval`. `toChatResponse` keeps it only when it is a non-empty string and drops it otherwise. Existing replies without it parse as before.
- [x] **5. Main drawer instruction rendering.** `ChatThread` takes a `showInstructions` boolean (the main drawer passes it, Studio doesn't) and renders `response.instruction` itself in an `AnimatedText` (wrapped in a `Box` with `data-cy="AIDrawerInstruction"`), using its own `shouldAnimate` and `scrollToEnd` so the thread follows the typing. Two places, nothing when absent:
  - `SET_VALUE`: directly under the value, before any footer slot output, inside `GeneratedValue`'s `footer` (`mt: 1.25`).
  - `NAVIGATE`: above the Navigate button (the "Block generated" text is the preceding `SYSTEM_OUTPUT` entry), in a column `Box` with `mb: 1.25`. Studio's `NAVIGATE` is unchanged.
  - Open: the instruction types in parallel with the response text, not after it. Options are a look-ahead merge into the preceding `SYSTEM_OUTPUT` (block flow) or sequencing consecutive `AnimatedText`s; both are deferred.
- [x] **6. Remove the dead Apply-only props from `ChatThread`:** `manualApplyFor`, `onManualApply`, `updatePromptApprovalStatus`, `urlChatZUID`, `setResponses`, plus its `useApplySetValue` and `useUpdatePromptApprovalStatusMutation` imports and the `applySetValue` call. Update both call sites: `AIDrawer/index.tsx` (still keeps its own `setResponses`, `updatePromptApprovalStatus` and `applySetValue` until step 7) and `StudioAIPanel.tsx` (drop `urlChatZUID`, `updatePromptApprovalStatus` and its hook, which was never called). `manualApplyFor` and `handleManualApply` stay in Studio.
- [x] **7. Remove the auto-apply toggle and state.**
  - `ChatThread`: drop `autoApply`, `setAutoApply`, `hideAutoApply`, the switch block in the settings `Collapse`, and the now-unused MUI imports (`FormControlLabel`, `FormGroup`, `Switch`).
  - `StudioAIPanel.tsx`: drop the `autoApply`, `setAutoApply` and `hideAutoApply` props and their comment. Studio still applies on arrival in its own `handleReply`, which is untouched.
  - `AIDrawer/index.tsx`: drop `autoApply` state, the auto-apply effect (~lines 390-466), and whatever it leaves unused (`responsesRef`, `updatePromptApprovalStatus` and its hook, `useApplySetValue`, `GENERATED_IMAGE_REF_KEY`). Keep `latestPromptZUIDs`, which drives animation. Leave the `mcp.ts` mutation in place if anything else uses it.
  - Remove `shell.autoApply` from all 6 locales in `public/locales/*/shell.json` once nothing uses it.
- [ ] **8. One stored session key.** Replace the per-path `chatStorageKey` template with the constant `ai-drawer-chatZUID` in `useLocalStorage`.
- [ ] **9. Delete the auto-select-latest logic:** the effect (~lines 218-250), `hasAutoSelectedLatestSessionRef`, its reset-on-`pathname` effect, and the `hasAutoSelectedLatestSessionRef.current = true` lines in `handleClearChat` and `handleBackToHistory`. No first-load fallback.
- [ ] **10. Stale stored ID.** If the stored ID is not in the sessions list, or its log fails to load, start a new chat instead of showing a broken thread. Old per-path keys are orphaned; ignore them.
- [ ] **11. Drop `key={pathname}` on `<AIDrawer>` in `Shell.tsx`** so the open thread isn't remounted on every navigation. Check what else relies on the remount (for example `isStartingNewChat` and the in-flight request refs) and that Studio still hides the drawer.
- [ ] **12. Cypress.** Do this after all code changes.
  - Rewrite `cypress/e2e/shell/ai-drawer.spec.js`, which clicks `AIDrawerSetValue` and toggles `AIDrawerAutoApplyToggle`.
  - The availability `describe` is still `describe.skip`.
  - Fix the three `ChatHistoryRow` count assertions (~lines 212, 224, 257, expecting 1, 1 and 2) that assume per-page history. The dev account is shared, so those counts will likely fail now.
  - Unskip the availability `describe` once it runs.
  - Run `cypress/e2e/studio/studio-undo-redo.spec.js`, which clicks `AIDrawerSetValue` in Studio. It should pass unchanged.
- [ ] **13. Run `npm run lint` and `npx tsc --noEmit`** before merge.

## Open questions

Not decided yet; don't build these without an answer.

1. **How should instructions animate?** Currently the instruction types out in an `AnimatedText`, in parallel with the response text (nothing sequences them), and `ChatThread` scrolls with it.
   - Should it animate at all, or appear instantly once the response is in?
   - If it animates, should it start only after the main response has finished typing, or in parallel with it?
   - Options if "after": a look-ahead merge into the preceding `SYSTEM_OUTPUT` for the block flow (instruction types in the same bubble), or general sequencing of consecutive `AnimatedText`s (a step state machine in `ChatThread`, opt-in so Studio is unchanged). The first is small and block-only; the second also covers `SET_VALUE` and the Navigate button timing but is a behavior change to the whole chat.
2. **Should instructions use the same `maxWidth` as the response text?** `GeneratedValue` caps text values at 160px (unset for images). Instructions are uncapped for now.

## To revisit

- **`SYSTEM_OUTPUT` instructions.** The backend says `SYSTEM_OUTPUT` carries no instruction (mattezra, 2026-12-07), so nothing renders for it. Still open with the team: prompts sent outside a content item come back as `SYSTEM_OUTPUT`, so they would show no instructions. Waiting on bobakzahedi (asked 2026-12-07, followed up 2026-12-08). If it changes, the parser already keeps a string `instruction` on any entry; only a render path is missing.

## Notes

- Prompt context outside content, code and Studio: `buildPromptRequest` sends no `modelZuid`, `itemZuid`, `code`, `filename` or `fields`, and an empty `refRegistry` unless the page registers refs. The request still builds. A backend change reportedly exists and will be tested manually. Out of scope.
- `useGetUsersRolesQuery` now runs on every route. `handlePrompt` returns early without a role.
- `drawerTitle` and the prompt context fall back to `shell.aiAssistantBeta` on routes other than content, blocks and code. Confirmed acceptable.
- The engine ref-registry (`getRefRegistry`, `useRegisterRef`) feeds `buildPromptRequest`. Apps register refs for the AI to drive; see the Architecture notes in the repo `CLAUDE.md`.
- Quick checks while working: `npx tsc --noEmit`, plus ESLint and prettier on changed files. Cypress and the full `npm run lint` are the final gate (step 13).

## Reference: testing the AI in Studio

- Needs a `user.staff` account to see Studio in the menu; `CODE` permission; `layout` or `full` mode.
- The page's model needs its own view file with real markup, not the default `{{this.autolayout()}}` view (it renders empty on dev, so the bridge never loads). `cypress/fixtures/studio.json` + `studio.html` are an example.
- Freestyle pages are excluded (per-item view under `/z/pvl/`).
- For Apply: the model needs an `images` field, and the reply must set a `3-…` file ZUID on it.
- The AI button only renders when `aiAllowed && !!aiPageView` (`StudioWrapper.tsx`).
- Writes go to the shared dev instance. Clean up anything created.
