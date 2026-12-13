---
"@aliou/pi-processes": patch
---

Create a process's log files before spawning it, so a log file that cannot be opened (for example EMFILE) no longer leaves an untracked child running. When opening a log file fails, the files opened before it are removed.
