---
"@aliou/pi-processes": patch
---

- Stop waking the agent when you stop a process on purpose.
- Always report an intentional stop, even with `onKilled: "ignore"`.
