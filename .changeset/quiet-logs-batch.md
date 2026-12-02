---
"@aliou/pi-processes": patch
---

- Keep Pi responsive while background processes write high volumes of output by batching log file writes per event-loop turn and decoding output lines without per-line buffer copies.
