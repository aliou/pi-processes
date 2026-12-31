# pi-processes

Public Pi package for managing background processes. Exposes multiple Pi extensions.

## Tool and command audience

The `process` tool and all `/ps:*` commands are for **LLM use only**, not for users directly. Users can monitor and control processes via `/ps` and `/ps:logs`, but they should never be the ones starting processes -- that is the agent's job.

During UI tests that require processes to be running, either give the user a prompt to send to the agent (which will start the processes via the `process` tool), or use tmux to drive it programmatically. Never instruct the user to run shell commands manually.

## Platform support

- macOS: supported
- Linux: supported
- Windows: not supported (the manager relies on POSIX process groups)

## Dependencies and scripts

The package requires Pi >=1.4.0. Track the Pi release the package targets: bump the bundled devDependency pins together when retargeting. Keep imported Pi-bundled packages in `peerDependencies` with `"*"` ranges, except `@earendil-works/pi-coding-agent` which requires `">=1.4.0"`, and exact local versions in `devDependencies`: `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, and `@earendil-works/pi-tui`. `@earendil-works/pi-schema` belongs in `dependencies`: Pi does not provide it to installed extensions. Run `pnpm install` after package metadata changes and check Pi package resolution with `pnpm why @earendil-works/pi-tui` and `pnpm why @earendil-works/pi-ai`.

Scripts live in `package.json`. The non-obvious ones:

- `pnpm gen:schema` regenerates `schema.json` from `extensions/processes/config/types.ts`; `pnpm check:schema` verifies it. The `--version` flag in both scripts must match `PROCESS_CONFIG_VERSION`, exported by the terminal migration in `extensions/processes/config/migrations/` (the loader stamps each migration's declared `version` after a successful run).
- When editing changesets, run `pnpm check:changesets` to validate frontmatter, package names, and bump types; the pre-commit hook also runs it.

## Testing

Unit tests live next to the source as `src/**/*.test.ts` and run with `pnpm test`.

Use unit tests for behavior that can be isolated with mocks: registry state, log storage, output parsing, watch matching, event emission, throttling, kill timeout behavior, command parsing, and other pure or narrowly scoped manager internals. Cover each behavior once at the highest practical existing seam; do not repeat delegate tests at every adapter or assert mocked pass-through calls. Unit tests should stay fast, deterministic, and Pi-independent. Mock child processes, filesystem access, timers, and process-group calls when the test is about manager behavior rather than operating-system behavior.

Regression tests for a specific bug fix live next to the source in their own file (e.g. `widget/setup.test.ts` for `widget/setup.ts`), not in a separate directory — locality keeps the guard visible to anyone editing the module. The full investigation and reproduction rationale belongs in the linked issue/PR and changeset, not the test. Test names should describe the behavior being guarded (`auto-closes after a short-lived process (<125ms throttle window)`), not the bug.

E2E tests run with `pnpm test:e2e` and use real temporary directories, real log files, and real child processes without the unit-test mocks. Manager E2Es live in `src/e2e/`, remain Pi-independent, and exercise the `ProcessManager` public API. Pi E2Es live in `extensions/e2e/`: RPC tests drive a real Pi subprocess through JSONL, and TUI tests drive interactive Pi through a pseudo-terminal. Both use the public faux provider from `@earendil-works/pi-ai/providers/faux` with scripted tool calls; they never call a real model.

Manager E2Es use `src/e2e/fixtures.ts`. Each test gets a `cwd` temporary directory that is removed with fixture cleanup. Use `addScript(name)` to copy a fixture script from `src/e2e/scripts/`, and `addFile(name, content?)` to create marker/input files. Pi E2Es use the sandbox and harnesses under `extensions/e2e/fixtures/`, `extensions/e2e/rpc/`, and `extensions/e2e/tui/`. Write commands explicitly in tests, such as `./server.sh`, `bash ./crash-on-file.sh`, or `node ./watcher.mjs`.

Avoid fixed sleeps in both unit and e2e tests. Prefer event-driven helpers that wait for process end, watch matches, output events, or marker-driven script behavior. Use fake timers only for intentional timer behavior in unit tests.

## Documentation

`docs/` holds both living docs (current behavior) and future-design notes (proposed work, prefixed `future-`). When a change to lifecycle, notifications, config, or public behavior lands, update the relevant `docs/` entry (start with `docs/notifications.md` for notification/event flow) and retire the matching future-design note by folding its landed behavior into a living doc.

When adding a doc, name it for its subject (`docs/notifications.md`, not `docs/new-foo.md`) and add it to `docs/README.md`. Anchor call-stack nodes to real symbols and plain repo paths, never line numbers.

## Rendering conventions

Build TUI output with `Container` + `addChild`. Do not join strings and pass them to `Text`.

- Render functions must be pure. Do not mutate `this.children` inside `render()`.
- Use a class extending `Container` (or implementing `Component`) for reused UI pieces.
- Use inline `Container` composition for one-off render trees.

### Untrusted text

Process output, names, commands, and cwd are untrusted display text. Never interpolate them into a rendered string raw.

- Log lines: `renderLogLine` from `extensions/shared/log-line.ts`.
- Bounded labels: `truncateForDisplay` from `extensions/shared/display-text.ts`.
- Everything else: `sanitizeForDisplay`.
- Truncate with `truncateToWidth` from `extensions/shared/truncate.ts`, never the one from `@earendil-works/pi-tui`. Pi's version injects `ESC[0m` and mis-parses non-SGR escape sequences.

## Builder pattern for UI helpers

UI helper functions return a `Component`; they never mutate a passed-in container.

- Name them `buildXxx(...)`, not `addXxx(container, ...)`.
- The caller adds the result: `container.addChild(buildXxx(...))`.

## Core layer boundaries

`src/` manages process state. It has no opinions about display.

- `ProcessManager` / `ProcessRegistry` return insertion order. No sorting, filtering, or formatting.
- Process IDs are opaque strings. Do not assume they are numerical or monotonically increasing.
- Display concerns (sorting, truncation, color) belong in the tool/UI layer only.

## Disk usage

Process output is stored twice on disk: once in the per-stream file (`stdout.log` / `stderr.log`) and again in `combined.log`. Each file is capped at 64 MB (`MAX_LOG_FILE_BYTES`) via truncate-and-restart, so budget ~128 MB per process for a stdout-only process and ~192 MB for one using both streams. The log directory is created lazily on first process start, so sessions that never start a process leave no temp directory behind.
