---
"@aliou/pi-processes": patch
---

Keep the legacy `ad-process:notification` copy out of the model's context so each process event reaches the model once. The copy stays in the session for third-party readers; a legacy message with no current twin (sessions from before the rename) still reaches the model.
