---
"@aliou/pi-processes": patch
---

- Emit a coarse `processes_changed` event when a process transitions to `terminating` or `terminate_timeout`, so `processes:changed` subscribers observe termination states without polling.
- Keep the log overlay open during the kill grace period: auto-hide now waits for a final status (`exited`/`killed`) instead of any non-`running` status.
