---
infra:
  note: The builder now logs one JSON line per event (infra/README.md, "Reading the log"); LOG_LEVEL in infra/.env sets how much.
---
- When something in the app breaks, you get a page that says so and helps you on, not a blank screen. If only a card or a panel fails, the map keeps working.
- Settings → Advanced has Diagnostics: a short log of what went wrong on this device, to copy when you report a fault. It is never sent by itself, and doesn't say who you are or where you have looked.
