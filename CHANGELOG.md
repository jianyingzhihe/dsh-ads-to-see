# Changelog

## 1.0.0 (2026-08-26)

- Host half: `adGate` session projection folds `step/end` /
  `assistant/message` completions; change feed broadcasts over the
  `/ad-gate/stream` SSE route with a 3-second per-session dedupe window.
- Browser half: fullscreen spoof-ad overlay with progress bar and countdown;
  ads queue when several steps finish in a row; input focus and body scroll
  are suppressed while the ad plays.
- Config via the bundle row (`enabled`, `duration`, `adTitle`, `adBody`),
  served to the browser at `/ad-gate/config`.
