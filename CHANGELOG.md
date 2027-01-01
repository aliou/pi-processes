# @aliou/pi-processes

## 0.15.1

### Patch Changes

- 7f94ec8: Show a message when `/ps:dock` has no running process to display.
- 03a7498: - Stop waking the agent when you stop a process on purpose.
  - Always report an intentional stop, even with `onKilled: "ignore"`.
- 470c5f0: - Stop leaving an untracked process running when its log files cannot be created.
  - Remove partial log files when a start fails.
- f6b41ca: Show each line once when a log view opens while output is flowing.
- c5fa85e: Keep the lines a process prints in `/ps:logs` while another tab is selected.
- 6c76090: - End a process that exits after a stop timed out, so `/ps:clear` can remove it.
  - Report one end when part of a stopped process outlives its main command.
  - Report success when a command exits cleanly but leaves a background helper running.

## 0.15.0

### Minor Changes

- 2c40ae6: Stop sending the deprecated `ad-process:notification` copy of each process notification. The hidden copy still reached the model, so every notification was in context twice. Extensions that match `ad-process:notification` must match `pi-processes:notification` instead. Notifications saved in older sessions still render.

### Patch Changes

- b71abcb: The stopped-processes context notice now includes each process's id, name, and truncated command.

## 0.14.1

### Patch Changes

- 09b2d54: Stopping a process also stops commands that moved to their own process group, such as `timeout 60 <cmd>`, instead of leaving them running.

## 0.14.0

### Minor Changes

- b3e9974: - Record background processes still running at shutdown in a `pi-processes:stopped` session entry.
  - On the next session start in the same branch, display an unconsumed stopped-process entry without waking the agent.
  - Show the stopped-process count when collapsed and each process name and command when expanded.

### Patch Changes

- 8c39c62: - Clarify collapsed process notifications with attention labels, semantic outcome colors, durations, and bold backticked process names.
  - Allow every process notification to expand or collapse on click, with details shown on one joined indented line.
- acac588: Use a `pi-processes` prefix for persisted message types. `ad-process:notification` is deprecated and will be removed in the future.
- e66bebf: - Emit a coarse `processes_changed` event when a process transitions to `terminating` or `terminate_timeout`, so `processes:changed` subscribers observe termination states without polling.
  - Keep the log overlay open during the kill grace period: auto-hide now waits for a final status (`exited`/`killed`) instead of any non-`running` status.
- 54a7e06: Keep Pi responsive during high-volume process output by batching asynchronous log writes with bounded backpressure and draining logs before process completion events.

## 0.13.9

### Patch Changes

- 87e980d: Mark the selected row in the `/ps` overview with a `›` cursor and an accent-colored name, so the selection stays visible in themes whose `selectedBg` is close to the background.
- c43e764: Report renames through `processes:changed` with reason `"updated"` instead of `"cleared"`, while retaining `"cleared"` for explicit clears and automatic reaping.
- bbb211b: Return promptly when a stopped process exits cleanly and report its actual exit once.
- 8cd1db5: Ensure `process start` log watches receive output emitted during the startup grace window, including output preceding an immediate exit.

## 0.13.8

### Patch Changes

- a1efe65: Document immediate-exit start results and using `Promise.allSettled()` to retain every outcome when Codemode starts processes in parallel.

## 0.13.7

### Patch Changes

- ad2143f: Use muted text for log-match notification summaries so matched output is visually distinct from agent responses while retaining the accented process prefix.

## 0.13.6

### Patch Changes

- bc2f131: Fix `wordToString` dropping `$'...'` and `$"..."` arguments after the `@aliou/sh` 0.4.0 parser update: ANSI-C parts now render their decoded value, locale strings render their inner parts, and unknown word parts throw instead of stringifying to an empty argument.

## 0.13.5

### Patch Changes

- ce3a0ae: Ship `CHANGELOG.md` in the npm tarball so pi can show the changelog when the extension updates.
- f498c6e: Add a `toolExposure` setting that controls how the `process` tool is registered, using pi's full `ToolExposure` set (`direct`, `model-only`, `codemode`, `deferred`, or `hidden`; default `direct`). `deferred` leaves the always-on tool list, so sessions that never manage processes stop paying its declaration cost; the model then reaches the tool only through `tool_search` or codemode, so enable one of them before choosing it. Unknown stored values fall back to `direct`. It is a global setting, offered only in the Global tab of `/ps:settings`, and a change applies on the next session start.
- 9d70b37: Cut the `process` tool's declaration cost. Parameter descriptions are shorter, update watch items no longer repeat the log-watch field descriptions, the attention guideline lives only in the `notify` description, the skill-pointer guideline and the process list hint are gone, and the codemode output type is declared without descriptions or constraints. The structured output payload is unchanged.
- 455a221: Surface processes that exit immediately at `process start` time. `ProcessManager.start` now waits up to a short grace window (150ms) for an immediate exit: a process that fails inside the window fails the tool call with its outcome (`exited immediately: exit code N` / `failed to spawn (...)` / `killed by SIG...`) instead of being reported as a plain successful start, a clean `exit 0` is reported in the start result, and healthy long-running starts still report running. Because the start result already carries the outcome, no lifecycle notification is emitted for an end reported at start time.

## 0.13.4

### Patch Changes

- a68725a: Hold process notifications while a compaction is in progress and deliver them once it ends. A turn notification that fired mid-compaction could previously append to the session and start a run before the compaction entry landed. Notifications that arrive between `session_before_compact` and `session_compact` / `session_compact_failed` are now held and delivered in arrival order with their original attention, including when compaction fails or is cancelled; log-match rate limiting still applies at arrival time.
- 4400cf1: Turn notifications always use Pi's steer path: on an idle host the notification starts a new run directly, and pi emits `before_agent_start` for runs started by custom messages, so handler-added system prompt sections survive the run. The idle-host workaround that persisted turn notifications without a turn and woke the host with a bare user message is removed.
- 4400cf1: Update the bundled Pi dependency pins to the Pi release this package targets. Peer ranges stay `"*"`, so installers keep resolving the versions the host bundles, and a single version of each Pi-bundled package is resolved.
- 7c12878: Expose idle-at-delivery and remaining wake conditions over the extension protocol. Persisted `ad-process:notification` message details now record `sessionIdle`, whether the Pi session was idle when the notification was delivered, so saved history can distinguish a completion that woke an idle session from one steered into an active run. The `processes:request:list` reply now carries a `wake` field per process with a notification config: the resolved exit attentions (`success`/`failure`/`killed`) and every configured log watch with whether it has already fired, so clients can tell when an idle session can still be woken by a process. Both fields are additive; delivery behaviour is unchanged.
- f399db5: Add reusable behavioral evals for process-tool use, validate returned running processes and accepted watches rather than attempted calls, and shut down managed processes when eval sessions finish.
- 0fb886f: Apply project settings only after Pi trusts the project. Untrusted repositories cannot override shell selection or background-command interception, and their config files are left unchanged. Show an ignored-config notice at session start and disable editing in the Local settings tab until trusted. Requires Pi >=1.4.0 and uses pi-utils-settings 0.24.0.

## 0.13.3

### Patch Changes

- d986a8f: Resolve the shell from the Termux `$PREFIX` (`$PREFIX/bin/bash`) and `$SHELL` on systems without `/bin/bash`, such as Android/Termux where Nix and standard Unix paths don't exist.

## 0.13.2

### Patch Changes

- b17b6bb: Click a log-match notification in the transcript to toggle its detail line, and click the dock to toggle it between collapsed and expanded. Both are fullscreen-only (regular mode leaves the mouse to the terminal); the keyboard paths (expand toggle, `/ps:dock`) are unchanged.

## 0.13.1

### Patch Changes

- 1a92e29: Fold failed and killed processes into `! N failed` and `■ N killed` summary tokens in the status widget, mirroring the existing `✓ N done` token. A new failure stays individual until the next process starts, then folds into the summaries.
- 9efa0c8: Inject the session `PI_*` variables (`PI_SESSION_ID`, `PI_SESSION_FILE`, `PI_PROVIDER`, `PI_MODEL`, `PI_REASONING_LEVEL`) into processes started via the `process` tool's `start` action, mirroring the environment pi's bash tool exposes.

## 0.13.0

### Minor Changes

- 4d53443: Persist context-level notifications immediately instead of deferring them to the next user prompt

  `context` and emitted `ignore` notifications (watch log matches, suppressed-match summaries, `onKilled: "context"`) are now sent with `triggerTurn: false` and no `deliverAs`, so Pi appends them as displayed custom messages right away — immediately when the agent is idle, and after the running turn's tool results otherwise. They still never wake or steer the agent.

  Requires the Pi extension host that appends custom messages at the turn's tool boundary (pi 0.84.4+, which fixed the mid-run append that made Anthropic requests 400). Peer ranges stay `*`, so there is no enforced floor: on pi ≤0.84.3 this option shape is unsafe (≤0.84.1 steers the active run; 0.84.2–0.84.3 appends mid-run and 400s). This release is developed and tested against pi 0.87.0, which the devDependencies pin.

  Previously these messages waited for the next user prompt: nothing appeared in the UI and nothing entered model context until the user typed again.

  Also bumps the tested pi toolchain to 0.87.0 (devDependencies only; peer ranges remain `*`).

- c3a8e28: Adopt pi's structured tool-output contract for the `process` tool

  The `process` tool now declares `ProcessToolOutputSchema`, a single union schema discriminated by `action` (pi allows one `outputSchema` per tool, so per-action schemas are impossible), and every action returns `structuredContent` alongside the model-facing text. Codemode scripts that call the nested process tool receive structured objects instead of parsing the text preview; model-facing `content` and the TUI renderers are unchanged.

  Every shape is declared once, schema-first: shared shapes live next to their owners — `ProcessInfoSchema` and the status/reason tuples in `src/types.ts`, the log-matcher/notify schemas in the notifications registry, match modes in `src/utils/match-line` — and each action's details type is _derived_ from its member schema (`Static`), so the input schema, runtime config, details types, and structured output cannot drift apart. The only hand-kept translation left is pi's `TruncationResult` (a TS interface, not a schema), mirrored for the output truncation and enforced at its single assignment site.

  The `output` action's payload additionally carries the raw filtered selection lines behind the preview, bounded by `tailLines` (≤2000 per stream) and the 5000-line scan window rather than the preview byte limit, mirroring pi's `bash` contract. Those line arrays live only in `structuredContent`: pi persists `details` in the session transcript but never persists `structuredContent`, so the transcript entry stays bounded while codemode callers get the full selection. `truncation` still describes only the model-facing preview.

  Also bumps the tested pi toolchain to 1.0.0 (`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`; devDependencies only, peer ranges remain `*` and optional). `typebox` stays at 1.3.27, the exact version pi 1.0.0 bundles.

### Patch Changes

- 6708947: Fire `before_agent_start` for turns woken by process notifications on an idle host

  When the host agent is idle, `turn` notifications are now persisted as displayed custom messages with `triggerTurn: false`, and the host is woken with a user message instead of a `triggerTurn` steer. A steer wake on an idle host starts the run through Pi's custom-message path, which never fires `before_agent_start` (#121), so the woken turn ran without system-prompt additions from that hook — and setups that require them rejected the request outright. The user-message wake goes through `pi.prompt()`, which fires `before_agent_start` like a user-typed prompt.

  While a run is active — or before any host lifecycle event has been observed — delivery still steers the active run unchanged. The delivery listener tracks host idleness from the session lifecycle, where `agent_settled` is the idle signal (`ctx.isIdle()` is still false in `agent_end` and `turn_end` handlers), sends at most one wake until the woken run starts, and re-arms once the host is idle again.

## 0.12.0

### Minor Changes

- 860d98e: Add an adopt API so other extensions can hand an already-running child process over to the manager. `ProcessManager.adopt(name, command, cwd, child, { initialStdout, initialStderr, startTime })` registers an externally spawned child (detached process group, piped stdio) as a managed process, and the new `processes:command:adopt` event-bus channel exposes it cross-extension. Adopted processes get the full managed lifecycle: log capture (including output produced before the handover), liveness watching, kill/stop, notifications, and dock/`/ps` visibility. This enables tools like a bash override that moves a long-running foreground command into the background without losing output.

## 0.11.2

### Patch Changes

- 622ee56: Fix session corruption when `context`/`ignore` notifications fire mid tool call. Pi appends non-turn custom messages directly into message history, so one arriving between an assistant `tool_use` and its pending `tool_result` made every later Anthropic request 400 until compaction or `/new`. These notifications now use `nextTurn` delivery, which safely defers them until the next user prompt. `turn` notifications are unaffected.

## 0.11.1

### Patch Changes

- 07ad522: Fix the process dock remaining visible after unpinning a finished process from `/ps` when no managed processes are still running.

## 0.11.0

### Minor Changes

- 2eff528: The `/ps:logs` overlay now has an opt-in soft-wrap mode (`w` key toggle).
  When enabled, long log lines expand into multiple display rows instead of
  being hard-clipped, making full content visible. Truncation remains the
  default for the `/ps` overview, dock, and the logs overlay.
- ca7c31d: The `/ps:logs` overlay now supports page scrolling: `PageUp`/`PageDown`
  move by a full viewport and `ctrl+u`/`ctrl+d` by half a viewport.

  Footers (`/ps` overview and `/ps:logs` overlay) now render compact
  shortcut hints: when a hint's key letter appears in its word, only the
  word is shown with the key highlighted in accent + bold ("w wrap" becomes
  "wrap"). When the hint list does not fit the footer width, a leading
  "? more" affordance appears; pressing `?` opens a stacked shortcuts
  overlay listing every available key.

### Patch Changes

- bb2666a: Fix the process dock not auto-closing after very short-lived processes.
  `hasSeenRunningProcess` is now set synchronously in the `STARTED` event
  handler (`handleStarted`) rather than only inside the throttled
  `hardRefresh`. Previously, a process that exited within the 125ms
  `scheduleRefresh` throttle window on a fresh session never set the flag,
  so the auto-close condition in `hardRefresh` never fired and the dock
  stayed open showing the finished process.
- 41a0bfd: Intentional process kills via /ps are now delivered as a context-level
  notification instead of being fully suppressed. The agent is not woken,
  but it receives the lifecycle message so it can keep its state accurate.
- 30163ff: Fixed a dead zone in the `/ps:logs` overlay where up to a screenful of
  scroll keypresses could be swallowed. The clamped viewport end is now
  written back to the scroll anchor in both the truncated and full render
  paths, so every keypress moves the view.

## 0.10.9

### Patch Changes

- 6e76b70: Update `@aliou/sh` from ^0.1.0 to ^0.2.2. Adapts `shell-utils` word stringification to the new AST: structured parameter expansions (`exp`/`slice`/`replace`/`index`), typed arithmetic expressions, and the new `BraceExp`/`ExtGlob` word parts.

## 0.10.8

### Patch Changes

- d5643bc: Detect tool render themes by shape instead of class identity so Pi and oh-my-pi render process calls correctly when package copies differ.

## 0.10.7

### Patch Changes

- 91adc0e: Support oh-my-pi's `renderCall(args, options, theme)` argument order.

  pi invokes `renderCall(args, theme, context)` while oh-my-pi passes the
  render options second and the theme third (documented in OMP's
  docs/extensions.md). The tool call renderer now detects pi's order by its
  `Theme` class instance and normalizes both orders, fixing
  `TypeError: theme.fg is not a function` crashes when rendering `process`
  tool calls under oh-my-pi. Supersedes #55.

## 0.10.6

### Patch Changes

- 6ec7e61: Adopt versioned config migrations from `@aliou/pi-utils-settings` 0.19.1.

  Migrations now declare a semver `version` and the loader stamps settings files
  automatically: the v0.9.4 shape migration targets `0.10.0`, and a terminal
  migration stamps every config with `0.10.6`. Settings files get
  `"version": "0.10.6"` on next load; no other user-visible change.

  `schema.json` is now generated by the bundled `pi-settings-schema` CLI, which
  owns the reserved `$schema` and `version` keys.

## 0.10.5

### Patch Changes

- 4ffc66e: Tweak process output and watch matcher rendering.

  Collapsed process output now separates the header from the preview with an
  empty line, and the `filter:` label uses a distinct tone from the pattern
  value. Pattern filters are quoted: double quotes for literal matches, single
  quotes when the literal contains a double quote, and slashes for regex.
  Expanded watch matcher lines in `start` and `update` apply the same quoting.

- c7f60f6: Improve the expanded process notification message (log match or process end).

  The expanded detail line now honors the `outputPad` setting instead of a
  hardcoded value, no longer leaves a blank line between the summary and
  detail line, and colors each field to match existing conventions elsewhere
  in the extension (status/exit tone, accent pattern). Log match
  notifications now surface the matched pattern and stream in the expanded
  view, and kill notifications surface signal details.

  The `attention` field is renamed to `notify` and reads in plain language
  (`now` / `next turn` / `silent`) instead of the raw `turn` / `context` /
  `ignore` enum. The log match `stream` field no longer repeats `literal` or
  `regex`, since the pattern itself is now quoted (`"..."`) or slash-wrapped
  (`/.../`) to show that.

## 0.10.4

### Patch Changes

- 94bf16e: Render carriage-return progress output as the final visible update in `/ps:logs` and the dock.

  Log watches now match the same plain visible line shown in the UI, so hidden CR-overwritten text, dropped escape payloads, and invisible styling bytes no longer trigger notifications.

## 0.10.3

### Patch Changes

- 7031d86: Default `notify.onSuccess` to `turn` so a finished process wakes an idle agent.

  Under v0.9.5 the flat `alertOnSuccess: true` boolean was clear enough that the agent set it on almost every start, so a completed build, test run, or encode always got a turn. The 0.10 rewrite replaced it with `notify.onSuccess`, defaulting to `context`, and the agent stopped opting in. `context` only reaches the agent if it happens to still be streaming when the process ends; an idle agent is never woken, so long one-shot commands finished silently and the user had to prod the agent.

  Servers and watchers that should not interrupt on a clean exit can still pass `notify.onSuccess: "context"`.

  The tool descriptions, prompt guidelines, and skill now state plainly that only `turn` reaches an idle agent, instead of claiming every exit notification brings the agent back.

## 0.10.2

### Patch Changes

- 000e0dc: Sanitize process output before rendering it in the `/ps:logs` overlay and the `/ps` preview. Both paths rendered raw log text since the 0.10 rewrite, so cursor movement, screen erase, alternate-screen switches, scroll regions, OSC/DCS/APC strings, and stray carriage returns reached the terminal and could corrupt the whole screen. v0.9.5 stripped these at render; the rewrite dropped that step.

  Escape sequences other than SGR colors are now removed, tabs are expanded so measured width matches drawn width, and colors are preserved (v0.9.5 dropped them). The dock gets the same treatment on top of its existing strip.

- e4d6cc5: Sanitize and width-truncate every place that renders process-controlled text: the `/ps` list, the dock tab strip, log labels and status widget, the pickers and completions, `/ps:kill` notifications, the plain-mode process lists, the process tool renders, and the notification summary. A name, command, or matched log line carrying an escape sequence could otherwise drive the terminal.

  Commands and names are now measured in terminal cells rather than JavaScript characters, so a wide-character name no longer draws 21 columns in a 12-column dock tab and emoji are no longer cut mid-surrogate. Colors cut off by truncation are re-closed instead of bleeding into the rest of the frame.

- 5c00907: Use one ANSI-safe `truncateToWidth` across every extension. Pi's version injects `ESC[0m` after the kept prefix and around the ellipsis, which ends a caller-applied background or foreground early and leaves the ellipsis and padding unstyled; it also mis-parses CSI sequences that do not end in `m`, `G`, `K`, `H`, or `J`, and can swallow visible text. The repo already had a corrected fork used by three tool renderers only. It now lives in `extensions/shared/truncate.ts`, has tests, and is used by the `/ps` overview, the `/ps:logs` overlay, and the dock as well.
- bf76d4d: Render log lines through one shared helper in the `/ps` preview, the `/ps:logs` overlay, and the dock. The three views each had their own copy of sanitize, truncate, and stream/match toning, which is how the overlay and preview ended up missing sanitization in the first place. The dock now shows process colors like the other two views.

## 0.10.1

### Patch Changes

- 544cdf3: Guard process-group helpers against non-positive pgids. `isProcessGroupAlive` now returns `false` and `killProcessGroup` now throws a `RangeError` when given a `0` or negative process-group ID, instead of probing or signaling the caller's own process group.
- 4cdc5c4: Handle async spawn errors on failed starts. When a spawn fails during initialization (e.g. a non-existent cwd), the child has no pid and emits its `error` event asynchronously; the null-pid path now attaches an error listener so the failure is captured on the record (real `ENOENT`/`EACCES` reason) instead of crashing the host via `uncaughtException`.

## 0.10.0

### Minor Changes

- a146230: Bound in-memory process output by both line count and a new configurable byte budget. `/ps`, `/ps:logs`, and the dock now append live output without repeatedly reading full log files, and show a marker when a burst drops lines.
- 530dd99: Create the per-session log directory lazily, so a session that never starts a process leaves no temp directory behind. Cap each log file at 64 MB via truncate-and-restart; when a file exceeds the cap it is reset to a marker line and writing continues, so old history is discarded to bound disk (and RAM on tmpfs) usage. Budget ~128-192 MB per process.
- e6937a3: Rewrite `@aliou/pi-processes` into a pi-agnostic core plus three focused Pi extensions, each owning a self-contained UI.

  ## One package, three extensions

  - `extensions/processes` — the core: the `process` tool, settings, notifications, and the `/ps` overview panel, `/ps:kill`, `/ps:clear`, `/ps:settings`.
  - `extensions/processes-logs` — the `/ps:logs` log overlay with per-process tabs, stream filtering, follow, and search.
  - `extensions/processes-dock` — the dock UI: `/ps:dock`, `/ps:pin`, the dock widget, and the status widget.
  - `extensions/shared` — shared UI primitives (`statusDot`, `processStatusTone`, `LineComponent`) so all three extensions render status the same way.
  - `src/` — the pi-agnostic process manager. No UI, no Pi imports.

  ## Harmonized UI

  - One status-dot glyph system across the `/ps` panel, the `/ps:logs` overlay tabs, and the dock. Every surface shows the same running / terminating / killed / success / failure states.
  - The panel, overlay, and dock read from the same shared helpers, so truncation, color, and status tone never drift between surfaces.
  - `/ps` Enter pins to the dock (pin/unpin toggle) instead of focusing.
  - The status widget below the editor shares the same dot system and reflows on terminal resize with `+N more` overflow.

  ## Better log watches

  - Watches are manageable at runtime via the new `process update` action: add, replace, remove, or clear watches on a running process without restarting it.
  - `start` and `list` output show active watches, and the `/ps:logs` overlay highlights matches.
  - Stale log-match notifications are suppressed after a process ends or is cleared — watches are unregistered on `process_ended`, so belated output events for a cleared id short-circuit instead of flooding the conversation. Closes #54.
  - Empty match patterns (literal and regex) are rejected at `start`.

  ## Process tool

  Seven actions: `start`, `list`, `output`, `update`, `write`, `stop`, `clear`.

  - `start` restores the `cwd` parameter.
  - `output` filters by stream (stdout/stderr/both) and matches patterns.
  - `write` sends stdin and optionally closes it; no-op calls are rejected.
  - `clear` removes finished process entries.

  ## `/ps:logs` overlay

  - Per-process tabs (`tab`), stream cycling (`s`), follow toggle (`f`), search (`/`), match navigation (`n`/`N`), jump-to-bottom (`G`), close (`q`).
  - `LogFileViewer` is cached per process across tab switches.
  - Tab labels share the panel's status system, so they match the overview rows.

  ## Dock and status widget

  - `/ps:dock` (`expand`/`collapse`/`close`) and `/ps:pin`. Dock height is measured in log rows.
  - The dock auto-unpins a killed focused process via `processes-changed`, so `/ps:kill` never has to touch the dock.
  - Status widget (`widget.showStatusWidget`, off by default) renders a compact line of status dots under the editor, reflowing on resize.

  ## Settings and migration

  - `/ps:settings` covers process-list, output, dock, follow, status-widget, and interception options, persisted across sessions.
  - Imports the legacy `process.json` on first run and migrates v0.9.4 settings forward to v0.10.0, preserving `widget.showStatusWidget`.
  - Stamps migrated `processes.json` files with `version: "0.10.0"`, so future migrations can key off an explicit config version instead of inferring from shape.

  ## Notifications

  - Configurable events (`onSuccess`/`onFailure`/`onKilled`) with attention levels (`turn`/`context`/`ignore`). Defaults: `onKilled` = `context`, `blockBackgroundCommands` = `false`.
  - Log-watch alerts fan out and are highlighted in the overlay; the dead `timeout` kind is removed.

  ## Intentional changes

  - Log watches match literally by default with one-shot `repeat: false` defaults.
  - Process IDs are opaque; sorting, truncation, and color are UI concerns only.
  - Managed processes keep running in detached process groups when pi is suspended (`Ctrl+Z`); log capture continues and match notifications deliver once pi is foregrounded.

  ## Polish and runtime fixes

  - Rate-limit delivered log-match notifications to 20 per minute across all processes, summarize suppressed matches, and cool down repeated matchers to 15 seconds.
  - Share one `statusColor` / `statusDot` mapping across panel, overlay, dock, and widget; exited-success uses `✓`, and the widget collapses finished-success processes into a `✓ N done` summary.
  - Clamp dock sidebar width to the longest active process name; truncate tab labels instead of padding.
  - Drop the dock bottom border and fix a line-overflow crash on narrow terminals.
  - Re-read dock widget config on each render so `/ps:settings` changes apply immediately.
  - Reap old finished records from the manager.
  - Preserve leading empty lines in tail-style log views.

  ## Tooling

  - Targets Pi 0.80.3. 508 unit tests and 6 e2e tests pass; typecheck and lint clean. Tests are excluded from published files.

### Patch Changes

- df8478b: Polish the dock chrome for a cleaner look.

  - Drop the vertical side rails and corner borders.
  - Use a single space of side padding instead of `│` rails.
  - Keep a top bar with the title.
  - In expanded mode, add a full-width rule between the process strip and the streaming logs.
  - In collapsed mode, show only the header and a short log preview — no process strip.
  - Leave the bottom open so the dock still sits flush against the editor.

- 4d5b4d6: Fix issue #58: `process output` no longer persists raw stdout/stderr arrays in tool-result `details`. Output details now contain only metadata, including optional truncation info, while the bounded text preview is returned as tool-result `content`.
- f0111d9: Limit delivered log-match notifications to 20 per minute across all processes, summarize suppressed matches, and increase repeated matcher cooldowns to 15 seconds. Lifecycle notifications remain exempt.

## 0.9.4

### Patch Changes

- 96bbcd3: Fix cwd parameter being ignored on process start

  The process tool always used the session working directory (ctx.cwd)
  when spawning processes, ignoring the cwd parameter passed by the LLM.
  This caused commands with relative paths to fail when a different
  working directory was specified.

## 0.9.3

### Patch Changes

- e812981: Relax Pi peer dependency ranges to avoid npm update conflicts in extension environments with older Pi package peers.

## 0.9.2

### Patch Changes

- c2287ac: Leave one terminal column unused in the collapsed log dock so long process output does not wrap into the editor.

## 0.9.1

### Patch Changes

- fbdf652: Refresh dependencies and migrate Pi imports to the `@earendil-works` namespace.
- 7ccfa67: Sanitize terminal control characters before rendering process logs in the UI.

## 0.9.0

### Minor Changes

- 8f15f76: Prevent crash on `/new` with running background processes

## 0.8.1

### Patch Changes

- b3060fb: Update Pi packages to 0.69.0. Migrate from @sinclair/typebox 0.34.x to typebox 1.x. Fix stale context in widget setup with mount/unmount pattern via session_shutdown handler.

## 0.8.0

### Minor Changes

- da0de08: Remove @aliou/pi-evals devDependency

## 0.7.2

### Patch Changes

- e7cbf6b: Name tool explicitly in promptGuidelines so it makes sense in the global system prompt Guidelines section

## 0.7.1

### Patch Changes

- 36fd5c6: Update Pi packages to 0.65.0.

  Migrate widget session lifecycle handling to current Pi session events, and align custom tool rendering with current Pi renderer requirements.

## 0.7.0

### Minor Changes

- 80f81ff: perf: replace polling timers with event-driven output rendering
- a8965ad: Add runtime log watch alerts for managed processes.

  - New `logWatches` option on `process` tool `start` action
  - Watches match log lines on `stdout`, `stderr`, or `both`
  - Default one-time behavior (`repeat: false`), with optional repeat mode
  - On watch match, emit visible UI event and trigger an immediate agent turn
  - Invalid watch config (including bad regex patterns) now fails fast at start time

- 2f33586: Process lookup now uses exact ID matching only. Fuzzy name/command matching via `find()` has been removed. The `id` parameter in tool actions accepts only the process ID returned by `start` and `list`. The `/ps` list UI merges the ID and Name columns into a single "Process" column showing `name (id)`.

## 0.6.4

### Patch Changes

- 11d03ca: Ship the bundled `pi-processes` skill and improve the published package docs.
- 2bdee75: Sync process help text and docs references with the current `/ps` commands and config paths.

## 0.6.3

### Patch Changes

- e1aa8cb: update Pi deps to 0.61.0

## 0.6.2

### Patch Changes

- 705b650: bump @aliou/pi-utils-settings to ^0.10.0 (local scope fix)

## 0.6.1

### Patch Changes

- 902eccb: Remove the unused dock follow-mode keyboard shortcut (`Shift+F`) and clean up stale docs.

  - remove `toggleFollow` from dock actions and keybinding types/defaults
  - update README command docs (`/ps:pin`, `/ps:logs`, `/ps:dock show|hide|toggle`)
  - remove incorrect global shortcut docs and clarify follow mode control via settings

## 0.6.0

### Minor Changes

- 67da7e3: Add `/ps:dock`, `/ps:focus`, `/ps:logs` commands. Add deprecated `/process:*` commands. Replace status widget with log dock. Preserve ANSI colors. Fix duplicate notifications. Use proper ThemeColor type.
- 8cd4247: Exclude local implementation plan documents from version control.
- 47bd895: Split widget hook into focused modules for types, status rendering, and setup.
- 905a499: Add `write` action to write to process stdin

  The process tool now supports writing to a running process's stdin:

  - `process action=write id=proc_1 input="hello\n"` - write data to stdin
  - `process action=write id=proc_1 input="quit\n" end=true` - write and close stdin

  Useful for interactive programs, testing RPC mode, and any scenario requiring input to be sent to a background process.

- 265d8ff: Reorganize process commands into per-command directories and split settings command internals.

### Patch Changes

- 9fa2188: Restore bottom border line on log overlay
- dbcd3d1: Split commands into separate files for better organization
- d0814e6: Improve tool result display when collapsed: show last 2 output lines, first 3 processes with status. Remove redundant action/status footer on success.

## 0.5.0

### Minor Changes

- da665cd: Add opt-in blocker for background bash commands: when enabled, `bash` tool calls that would spawn a background process (`&`) are held for approval before execution.

  Fix process list column truncation on narrow terminals. Move `@mariozechner/pi-tui` to peer dependencies.

### Patch Changes

- 3ccf461: Fix TUI crash when rendered lines exceed terminal width. Add width guards to widget status line, process list panel, and process picker component.

## 0.4.7

### Patch Changes

- abcfd26: mark pi SDK peer deps as optional to prevent koffi OOM in Gondolin VMs

## 0.4.6

### Patch Changes

- be41cbd: Fix: include real source files

## 0.4.5

### Patch Changes

- 328571f: Move to standalone repository

## 0.4.4

### Patch Changes

- 18a2b3e: Fix process command shell resolution to avoid relying on `$SHELL`.

  - Keep explicit settings override via `execution.shellPath`
  - Fallback to known bash paths for consistent `-lc` behavior
  - Add/update unit tests for resolver behavior

## 0.4.3

### Patch Changes

- Updated dependencies [7df01a2]
  - @aliou/pi-utils-settings@0.4.0

## 0.4.2

### Patch Changes

- d8b1ecd: Align process tool renderCall header with shared tool header guidelines (tool/action/main args/options/long args) and keep result footer spacing consistent.

## 0.4.1

### Patch Changes

- 1167a3d: Remove auto-stream of logs widget on process start. The log stream widget should only appear when the user explicitly runs /process:stream.
- Updated dependencies [756552a]
  - @aliou/pi-utils-settings@0.3.0

## 0.4.0

### Minor Changes

- 393b9d7: Rename tool and commands from `processes` to `process`. Add /process:stream, /process:logs, /process:kill, /process:clear commands with autocomplete. Add settings support via /process:settings. Auto-stream logs widget on process start.

## 0.3.4

### Patch Changes

- 228d44d: Fix spurious "requires interactive mode" notification on TUI dismiss
- e9916ca: Strip all CSI sequences in stripAnsi, not just SGR and a few cursor codes

## 0.3.3

### Patch Changes

- b5c4cd1: Update demo video and image URLs for the Pi package browser.

## 0.3.2

### Patch Changes

- dccbf2d: Add preview video to package.json for the pi package browser.

## 0.3.1

### Patch Changes

- 7736c67: Update pi peerDependencies to 0.51.0. Reorder tool execute parameters to match new signature.

## 0.3.0

### Minor Changes

- 055fae4: Trigger agent turn on process end based on alert flags. Rename `notifyOnSuccess`/`notifyOnFailure`/`notifyOnKill` to `alertOnSuccess`/`alertOnFailure`/`alertOnKill`. These flags now control whether the agent gets a turn to react when a process ends, rather than just sending a silent message.

## 0.2.2

### Patch Changes

- 308278c: Fix ANSI rendering and output truncation in process tool results.

  - Strip ANSI escape codes from tool output rendering to prevent background color artifacts.
  - Show "ANSI escape codes were stripped from output" warning when codes were present.
  - Truncate output sent to agent context (200 lines / 50KB tail) to avoid flooding context window.
  - Append full log file paths in truncation notice.
  - Fix widget crash when many processes exceed terminal width.
  - Fix /processes panel crash from header scroll suffix and long process names.

## 0.2.1

### Patch Changes

- 5f27afd: Bump to Pi v0.50.0.

## 0.2.0

### Minor Changes

- 6477f44: Major refactor for Unix-correct process lifecycle and event-driven architecture.

  Breaking changes:

  - Unix-only: extension now disables itself on Windows with a UI warning
  - `start` action now requires explicit `name` parameter (no auto-inference)

  New features:

  - Process group signals (SIGTERM/SIGKILL) for reliable termination
  - New process statuses: `terminating`, `terminate_timeout`
  - Event-driven manager API (`process_started`, `status_changed`, `ended`)
  - Widget and TUI are now event-driven (no polling)

  Improvements:

  - Immediate SIGKILL on shutdown for fast pi exit
  - Spawns via `/bin/bash -lc` with detached process groups
  - Process-group liveness checks
  - Codebase restructured: types in `constants/`, utils in `utils/`, tool actions split

## 0.1.1

### Patch Changes

- a0cecd3: Migrate from overlay to full-screen editor-replacing view. Remove vendored tui-utils build step.

## 0.1.0

### Minor Changes

- 626f610: Initial release for the processes extension.
