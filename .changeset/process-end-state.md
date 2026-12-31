---
"@aliou/pi-processes": patch
---

- End a process that exits after a stop timed out, so `/ps:clear` can remove it.
- Report one end when part of a stopped process outlives its main command.
- Report success when a command exits cleanly but leaves a background helper running.
