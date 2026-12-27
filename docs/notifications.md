# Process notifications

This document describes how process lifecycle and log-watch events become
notifications that reach the agent, which user options control each path, and
which paths bypass user config. It covers the event flow only — UI rendering
(`/ps`, dock, logs overlay) is out of scope.

There are two layers:

1. **NotificationService** (`extensions/processes/notifications/service.ts`)
   listens to the `ProcessManager` event bus, classifies the end, resolves an
   attention level, and emits a language-neutral payload on
   `CHANNELS.NOTIFICATION`.
2. **Delivery listener** (`extensions/processes/handlers/notifications.ts`)
   subscribes to `CHANNELS.NOTIFICATION`, applies log-match rate limiting, and
   converts each payload into one persisted `pi-processes:notification` custom
   message via `sendProcessNotificationMessage`. The former
   `ad-process:notification` type is no longer sent; its renderer remains only
   for messages saved in older sessions.

UI extensions (`processes-logs`, `processes-dock`) also observe
`CHANNELS.NOTIFICATION` for display concerns (e.g. log-match highlighting) but
do not affect delivery.

### Delivery timing

`turn` notifications always use Pi's `steer` path, reaching an active run
after its current tool calls finish. On an idle host the same options start a
new run from the notification, and pi emits `before_agent_start` for runs
started by custom messages, so handler-added system prompt sections survive.

While a compaction is in progress (`session_before_compact` until
`session_compact` / `session_compact_failed`), deliveries are held instead of
sent: pi's `prompt()` refuses prompts during compaction, and a
turn notification sent mid-compaction would otherwise append to the session
and start a run before the compaction entry. Held notifications
are delivered in arrival order with their original attention once compaction
ends, whether it succeeded, failed, or was cancelled. Log-match rate limiting
still applies at arrival time, so a burst during compaction counts against
the same 20-per-60s window.

Every persisted `pi-processes:notification` message records `sessionIdle` in its
details: whether Pi reported the session idle at delivery time, observed live
via `ctx.isIdle()` at the moment the message is sent (including compaction),
so saved history can distinguish a completion that woke an idle session from
one steered into an active run. The field is recorded once per send: for
notifications flushed when a compaction ends, it reflects whatever Pi reports
at that moment. The payload broadcast on `CHANNELS.NOTIFICATION` is unchanged.

`context` and emitted `ignore` notifications are sent with `triggerTurn: false`
and no `deliverAs`: they never wake or steer the agent, and they persist as
displayed custom messages immediately. While a turn is running, Pi holds them
and appends once every tool result of the turn is in, so they never split a
tool call from its result.

## Per-process notify config

Registered by the `process start` and `process update` tools
(`normalizeNotifyConfig` in `extensions/processes/tools/notify.ts`):

| Field        | Type                              | Default   |
| ------------ | --------------------------------- | --------- |
| `onSuccess`  | `"turn"` \| `"context"` \| `"ignore"` | `"turn"`  |
| `onFailure`  | `"turn"` \| `"context"` \| `"ignore"` | `"turn"`  |
| `onKilled`   | `"turn"` \| `"context"` \| `"ignore"` | `"context"` |
| `logMatches` | `LogMatcherConfig[]`              | `[]`      |

Each `LogMatcherConfig`:

| Field    | Type                              | Default   |
| -------- | --------------------------------- | --------- |
| `pattern` | `string` (≤500 chars, non-empty) | required  |
| `mode`   | `"literal"` \| `"regex"`          | `"literal"` |
| `stream` | `"stdout"` \| `"stderr"` \| `"both"` | `"both"`  |
| `repeat` | `boolean`                         | `false`   |
| `on`     | `"turn"` \| `"context"` \| `"ignore"` | `"turn"`  |

There are no global settings that affect notifications. The extension config
(`ProcessConfig` in `extensions/processes/config/types.ts`) only covers
execution, output retention, and UI — none of it changes attention or delivery.

## Attention levels

An attention level is resolved per event and mapped to Pi send options by
`attentionToSendOptions` (`extensions/processes/notification-sender.ts`):

| Attention | `triggerTurn` | `deliverAs` | Agent effect |
| --------- | ------------- | ----------- | ------------ |
| `turn` | `true` | `steer` | Steers an active run after its current tool calls; on an idle host, starts a new run from the notification. |
| `context` | `false` | — | Persists and displays immediately; never wakes or steers the agent. Mid-run, Pi appends it after the turn's tool results. |
| `ignore` | `false` | — | Suppressed for successful exits and external kills; emitted log matches persist without waking the agent. Failures are promoted to `context`. |

Every delivered message has `display: true`. A context-level message is visible
in the UI as soon as Pi appends it (immediately when idle, at the turn's tool
boundary while running) and participates in model context from the next
provider request on — no user prompt required.

## Lifecycle notifications

`NotificationService.handleProcessEnded` runs on every `process_ended` event
(deferred to a macrotask so the start tool can mark immediate exits as
start-reported first). `executeStart` supplies an `onSpawn` callback to
`ProcessManager.start`, which registers the notify config after process creation
and before the startup grace wait. The service then classifies the end, resolves
attention from the per-process config or defaults, and either emits or
suppresses.

### Immediate exits at start time

`ProcessManager.start` waits up to `START_EXIT_GRACE_MS` (150ms,
`src/manager/limits.ts`, overridable through the `startExitGraceMs` manager
option) for the spawned process to exit before returning. Healthy long-
running starts pay the full window once and report `running`. A process that
exits cleanly inside the window is reported with its final state (`Process
<name> (<id>) exited immediately: exit code 0.`); one that fails inside the
window fails the tool call instead — the `process start` error reads
`Process <name> (<id>) exited immediately: exit code N` (or `failed to
spawn (...)` / `killed by SIG...`), so an immediate failure can no longer
look like a successful start.

An end reported this way carries no new information for the agent, so it
does not become a lifecycle notification at all. When the tool that started
the process sees a non-live return value, it sets a start-reported marker on
the notification registry (`markStartReported`, mirroring the intentional-
stop marker). When `handleProcessEnded` consumes the marker it suppresses
the notification entirely, regardless of resolved attention or the forced-
display rule. The intentional-stop bypass runs before the marker is read and
is unchanged.

### Classification

`classifyProcessEnd` (`extensions/processes/notifications/classify.ts`):

| `ProcessInfo.status` / `endReason`          | Kind      |
| ------------------------------------------- | --------- |
| `status === "killed"`                       | `killed`  |
| `success === true`                          | `success` |
| `endReason` ∈ `spawn_error`/`missing_pid`/`lost` | `crash` |
| `exitCode !== null && exitCode !== 0`       | `crash`   |
| otherwise                                   | `failure` |

`terminate_timeout` never reaches `process_ended`: `ProcessManager.kill` sets
`endTime` and transitions to `terminate_timeout`; the `close` handler bails on
the `endTime` guard. Both transitions (`terminating`, `terminate_timeout`)
do emit a coarse `processes_changed` event, so external subscribers see the
state change; the timeout detail itself is carried by the tool result
(`KillResult.reason: "timeout"`) instead.

### Attention resolution

`resolveAttention` picks the config field for the kind, falling back to
`DEFAULT_ATTENTION`:

| Kind      | Config field | Default   |
| --------- | ------------ | --------- |
| `success` | `onSuccess`  | `turn`    |
| `failure` | `onFailure`  | `turn`    |
| `crash`   | `onFailure`  | `turn`    |
| `killed`  | `onKilled`   | `context` |

### Forced display for crashes/failures

After resolving attention, the service forces a minimum of `context` for
`crash` and `failure`:

- If attention is `ignore` and the kind is `crash` or `failure`, attention is
  upgraded to `context` and the notification is emitted.
- If attention is `ignore` and the kind is `success` or `killed`, the
  notification is suppressed entirely (no emit).

This means `onFailure: "ignore"` cannot silence a failed process — failures
always notify, so it becomes a context message: persisted immediately,
without waking or steering the agent.
`onSuccess: "ignore"` and `onKilled: "ignore"` suppress their notifications.

### Intentional stops (config bypass)

A stop is *intentional* when it goes through `killIntentionally`
(`extensions/processes/handlers/kill-process.ts`), which calls
`registry.markIntentionalStop(id)` before `manager.kill`. Three entry points
use it:

- The `process stop` tool.
- The `/ps:kill` command.
- The `/ps` overview panel `x` key (via `requestKill` →
  `CHANNELS.COMMAND_KILL`).

The service consumes the intentional-stop marker as soon as it receives
`process_ended`, before `killIntentionally` can clear it on return. It passes
that decision to the deferred callback. When `handleProcessEnded` sees an
intentional stop, it **bypasses the
per-process config entirely** and emits a single `context` notification with
the classified kind. The agent is not woken, but it learns the process ended.
User `onKilled`/`onSuccess`/`onFailure` settings are ignored on this path.

If the kill fails (`not_found`/`error`) or the process is already dead, the
intentional-stop marker is consumed back and the normal path runs.

### End-state callstacks

Each block shows the call chain and the notification it produces. "Emit" means
a `CHANNELS.NOTIFICATION` payload with the shown attention; the delivery
listener then sends it as a Pi message.

`ProcessRuntimeController.finishLogs` appends final partial lines and awaits
`ProcessLogStore.finish` before an `exited` or `killed` transition. Consequently,
`process_ended` and its notification follow completed per-stream and combined
log writes.

#### Normal success

```
child process exits 0
  ProcessRuntimeController.child.on("close")          src/manager/process-runtime-controller.ts
    await finishLogs(managed)
      transition(managed, "exited")
      emit process_ended
        NotificationService.handleEvent               extensions/processes/notifications/service.ts
          setImmediate → handleProcessEnded
            classifyProcessEnd → "success"
            resolveAttention → config.onSuccess ?? "turn"
            emit kind=success attention=<onSuccess>
              delivery listener → sendProcessNotificationMessage(triggerTurn=<onSuccess>)
```

Default: a turn. `onSuccess: "context"` downgrades to a context message.
`onSuccess: "ignore"` suppresses.

#### Normal failure (non-zero exit)

```
child process exits non-zero
  ProcessRuntimeController child.on("close")
    transition(managed, "exited")
      emit process_ended
        handleProcessEnded
          classifyProcessEnd → "crash"          (exitCode !== 0)
          resolveAttention → config.onFailure ?? "turn"
          forced display: onFailure==="ignore" → upgraded to "context"
          emit kind=crash attention=<resolved or "context">
            delivery listener → sendProcessNotificationMessage
```

Default: a turn. `onFailure: "ignore"` becomes a context message (never fully
silent).

#### Spawn error / missing pid / lost

```
spawn error (or liveness tick detects lost/missing_pid)
  handleSpawnError / livenessTick
    transition(managed, "exited")
      emit process_ended
        handleProcessEnded
          classifyProcessEnd → "crash"
          resolveAttention → config.onFailure ?? "turn"
          forced display: ignore → "context"
          emit kind=crash attention=<resolved or "context">
```

Same as normal failure: defaults to turn, `ignore` forced to context.

#### External kill (signal from outside the manager)

```
external signal kills the process group
  child.on("close", code, signal)
    transition(managed, "killed")                signal branch
      emit process_ended
        handleProcessEnded
          isIntentionalStop? no (no marker)
          classifyProcessEnd → "killed"
          resolveAttention → config.onKilled ?? "context"
          (no forced display for killed)
          attention==="ignore" → suppressed; else emit kind=killed
            delivery listener → sendProcessNotificationMessage(triggerTurn=<onKilled>)
```

Default: a context message (no turn). `onKilled: "turn` promotes to a turn.
`onKilled: "ignore"` suppresses.

#### Intentional stop (config bypass)

```
/ps panel "x" | /ps:kill | process stop tool
  requestKill / executeStop
    COMMAND_KILL handler                         extensions/processes/handlers/commands.ts
      killIntentionally                          extensions/processes/handlers/kill-process.ts
        registry.markIntentionalStop(id)
        manager.kill(id, opts)
          transition(managed, "killed"|"exited")
            emit process_ended
              handleEvent → registry.consumeIntentionalStop(id)
              setImmediate → handleProcessEnded
                isIntentionalStop? yes
                  BYPASS config — emit kind=<classified> attention="context"
                    delivery listener → sendProcessNotificationMessage(triggerTurn=false)
```

Always a context message. Config is ignored. The agent is not woken. If the
process group is gone when the child closes, the stop returns immediately with
the recorded exit status.

#### Kill timeout (terminate_timeout)

```
manager.kill SIGTERM grace period expires, process still alive
  ProcessRuntimeController.kill                     src/manager/process-runtime-controller.ts
    endReason = "kill_timeout"; endTime = Date.now()
    transition(managed, "terminate_timeout")       (no process_ended emit — not exited/killed; emits processes_changed)
      returns KillResult { ok: false, reason: "timeout" }
  child.on("close") later → finishLogs(managed), no second process_ended
```

No notification. The timeout is reported through the tool/command result only.
The `terminating` and `terminate_timeout` transitions emit a coarse
`processes_changed` event (no `process_ended`, which stays reserved for final
states), so `processes:changed` subscribers observe the state changes without
polling.

## Log-watch notifications

`NotificationService.handleOutputChanged` runs on every
`process_output_changed` event. Watches supplied to `process start` are
registered on spawn, so they also cover output emitted during the startup grace
window, including output before an immediate exit. The service syncs the
compiled matcher set for the process, evaluates matchers against the appended
text, and emits one `log_match` payload per match with the matcher's `on`
attention.

```
process emits output
  ProcessOutput append
    emit process_output_changed { id, appendedText }
      NotificationService.handleOutputChanged
        registry.getWatchState(id) → null? return
        syncMatcherState(id, watchState)
        evaluateLogMatchers(matchers, appendedText, now)
          per matcher: skip if !repeat && fired; cooldown if repeat+fired
          per line: stream filter, plainTextForDisplay, lineMatcher
        for each match:
          emit kind=log_match attention=match.on
            delivery listener → rate-limit check → sendProcessNotificationMessage
```

Matcher behavior:

- `repeat: false` (default) fires once per process lifetime.
- `repeat: true` fires again after a 15s cooldown
  (`LOG_MATCH_COOLDOWN_MS`).
- Lines are normalized with `plainTextForDisplay` before matching, so CR
  progress lines and escape bytes do not fire watches.
- Lines longer than 10 000 chars are skipped.

Log-match `on: "ignore"` intentionally retains the match as context rather
than suppressing it. The delivery listener treats it like `context`, so it does
not wake or steer the agent and persists immediately (mid-run, after the
current turn's tool results). Use either
value when a match is useful later but requires no immediate response.

### Log-match rate limiting

The delivery listener caps live `log_match` deliveries at 20 per 60s window
(`MAX_LOG_MATCH_NOTIFICATIONS_PER_WINDOW`, `NOTIFICATION_WINDOW_MS`). Overflows
are counted and flushed as a single summary at window end:

```
log_match payload arrives
  delivery listener
    window expired or new? flush prior suppressed summary (kind=log_match_suppressed, attention=context)
    sentInWindow >= 20? suppressed++; return
    sentInWindow++; sendProcessNotificationMessage
  (window timer) flushSuppressedSummary
    emit kind=log_match_suppressed summary "Suppressed N log-match notifications..."
```

The summary is always `context`.

## Summary matrix

| End state                | Kind     | Default attention | Config field | `ignore` effect        | Bypassed by intentional stop? |
| ------------------------ | -------- | ----------------- | ------------ | ---------------------- | ----------------------------- |
| exit 0                   | success  | turn              | `onSuccess`  | suppressed             | yes → context                 |
| exit non-zero            | crash    | turn              | `onFailure`  | forced to context      | yes → context                 |
| spawn_error/missing/lost | crash    | turn              | `onFailure`  | forced to context      | yes → context                 |
| external signal          | killed   | context           | `onKilled`   | suppressed             | yes → context                 |
| intentional stop         | (classified) | context       | —            | —                      | (this is the bypass)          |
| early exit reported in start result | — | suppressed (failures fail the tool call) | — | — | — |
| kill timeout             | —        | —                 | —            | —                      | no emit (tool result only)    |
| log match                | log_match | turn             | matcher `on` | delivered as context   | n/a                           |
| log-match overflow       | log_match_suppressed | context | —    | —                      | n/a                           |

## References

- `extensions/processes/notifications/service.ts` — event handling, attention
  resolution, intentional-stop bypass, log-match emission.
- `extensions/processes/notifications/classify.ts` — end classification.
- `extensions/processes/notifications/registry.ts` — per-process config and
  intentional-stop markers.
- `extensions/processes/handlers/kill-process.ts` — intentional stop marking.
- `extensions/processes/handlers/notifications.ts` — delivery listener and
  log-match rate limiting.
- `extensions/processes/notification-sender.ts` — attention → Pi send options.
- `extensions/processes/tools/notify.ts` — config normalization and defaults.
- `src/manager/process-runtime-controller.ts` — `process_ended` emission,
  `terminate_timeout` non-emit, `close`/`error`/liveness paths.
