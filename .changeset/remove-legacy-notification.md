---
"@aliou/pi-processes": minor
---

Stop sending the deprecated `ad-process:notification` copy of each process notification. The hidden copy still reached the model, so every notification was in context twice. Extensions that match `ad-process:notification` must match `pi-processes:notification` instead. Notifications saved in older sessions still render.
