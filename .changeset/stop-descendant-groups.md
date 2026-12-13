---
"@aliou/pi-processes": patch
---

Stopping a process also stops commands that moved to their own process group, such as `timeout 60 <cmd>`, instead of leaving them running.
