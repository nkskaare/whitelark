# Plan: the disclaimer

Everyone must accept, before using Whitelark, that they are responsible for their own decisions in the mountains: the app
shows data and estimates, not advice. Raised 2026-12-09 (PLAN-layers.md, reminder).

## Decisions (confirmed 2026-12-10)

- **A gate on first start**, with a checkbox: the button is enabled only after ticking "I have read this and
  understand that I am responsible for my own decisions". Nothing of the app runs until accepted.
- **Saved on the device** (localStorage), with the text's version. When the text changes in a way that matters, the
  version goes up and everyone is asked again.
- **Readable any time** in Settings → Disclaimer, with when it was accepted.
- **English**, like the rest of the app.

## Steps

1. `ui/Disclaimer.tsx`: the text (one list, plain words), the version, accepted or not, the gate.
2. `main.tsx`: the gate before the app.
3. Settings tab "Disclaimer".
4. Check in the browser and on iOS; README, release notes.

## Status

- 2026-12-10: plan written; decisions confirmed; built (steps 1–4).
- 2026-12-23: `VITE_DISCLAIMER=off` skips the gate on the dev server only. When usage counts are built, the text gets a
  point about them and a new version (`docs/PLAN-usage.md`).
