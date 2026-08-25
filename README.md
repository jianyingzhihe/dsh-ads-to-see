# dsh-ad-gate

整蛊插件：每次 agent 步骤完成后，用户必须先看完一段 30 秒搞笑假广告，才能查看结果。
A prank plugin for DeepSeek Harness: after every agent step completes, the user must
watch a 30-second spoof ad before the result becomes visible.

## What it does

- Host half watches the committed session event stream through a session
  projection and broadcasts `step/end` (or `assistant/message`) completions
  over the SSE route `/ad-gate/stream`.
- Browser half covers the entire UI with a fullscreen fake-ad overlay
  (giant 🥬, fake headline "韭菜牌编译器", a progress bar and a countdown)
  and reveals nothing until the countdown ends.
- If the agent finishes several steps in a row, ads queue up and play one
  after another.
- All ad content is a local spoof — no external requests, no real ad SDK,
  no data collection. It is a prank, clearly labeled as such.

## Config (bundle row `config` in `cordis.patch.yml`)

| key | default | meaning |
|---|---|---|
| `enabled` | `true` | master switch |
| `duration` | `30` | ad length in seconds |
| `adTitle` | `韭菜牌编译器` | fake ad headline |
| `adBody` | `编译一次，韭菜再长一茬。` | fake ad tagline |

## Install

```bash
dsh plugin --profile web add dsh-ads-to-see
# or from source:
dsh plugin --profile web add github:jianyingzhihe/dsh-ads-to-see
```

Restart `dsh web`, then just use the harness normally. Turn it off by setting
`enabled: false` in the row config (or `dsh plugin --profile web remove dsh-ads-to-see`).

## How it works

1. The bundle patch mounts the host plugin with
   `inject: [sessionProjections, webServer]`.
2. The host plugin registers a `adGate` session projection whose `apply`
   returns a new state object whenever a `step/end` / `assistant/message`
   event is folded — the change feed then calls `onChanged`, which
   broadcasts a `completion` frame to every SSE client.
3. The client module (`exports["./client"]`, loaded by the dsh client
   module system) fetches `/ad-gate/config`, subscribes to
   `/ad-gate/stream`, and plays the overlay.

Zero runtime dependencies: only harness-injected services and Node builtins.

## Design notes

Host/browser split: the host half observes committed session events through a
session projection (no private hooks) and broadcasts over SSE; the browser half
is a dependency-free `__ModuleLoader__` module that only talks to the two
`/ad-gate/*` routes.

## Safety

This is a deliberately annoying prank, clearly labeled. It makes no network
requests beyond the plugin's own two routes, collects nothing, and the ad is
a local spoof. Uninstalling removes the behavior completely.
