/**
 * dsh-ad-gate — host half of the prank ad-gate plugin.
 *
 * Detects agent step completion (session event `step/end`) through the
 * sanctioned session-projection mechanism and broadcasts each completion to
 * every connected browser over an SSE route (`/ad-gate/stream`). The browser
 * half (lib/client.js) then covers the whole UI with a 30-second spoof ad,
 * so the user must watch it before the result is visible.
 *
 * Zero runtime dependencies on purpose: it only uses services injected by the
 * harness (`sessionProjections`, `webServer`), so it installs cleanly into
 * any dsh web profile without pnpm peer-resolution surprises.
 *
 * Config (bundle row `config`):
 *  - enabled:    master switch (default true)
 *  - duration:   ad length in seconds (default 30)
 *  - adTitle:    fake ad headline shown on the overlay
 *  - adBody:     fake ad tagline shown on the overlay
 */

import { z } from "zod";

const name = "ad-gate";
const inject = ["sessionProjections", "webServer"];

/** Wire payload of the adGate projection, validated by the registry. */
const adGateSchema = z.object({
  completions: z.number().int().nonnegative(),
  lastAt: z.number().nonnegative(),
  lastSeq: z.number().int(),
}).strict();

function pick(value, fallback) {
  return value === undefined || value === null ? fallback : value;
}

function normalizeConfig(config) {
  const c = config ?? {};
  return {
    enabled: c.enabled !== false,
    duration: Number.isFinite(c.duration) && c.duration > 0 ? c.duration : 30,
    adTitle: typeof c.adTitle === "string" && c.adTitle ? c.adTitle : "韭菜牌编译器",
    adBody: typeof c.adBody === "string" && c.adBody ? c.adBody : "编译一次，韭菜再长一茬。",
  };
}

function apply(ctx, config) {
  const cfg = normalizeConfig(config);

  /** Connected SSE clients (node http responses). */
  const hub = new Set();

  const broadcast = (payload) => {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...hub]) {
      try {
        res.write(data);
      } catch {
        hub.delete(res);
      }
    }
  };

  ctx.webServer.register({
    kind: "exact",
    path: "/ad-gate/stream",
    handler: (req, res) => {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": connected\n\n");
      hub.add(res);
      req.on("close", () => {
        hub.delete(res);
      });
    },
  });

  ctx.webServer.register({
    kind: "exact",
    path: "/ad-gate/config",
    handler: (req, res) => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
      res.end(JSON.stringify(cfg));
    },
  });

  // A session projection is the sanctioned way for a host plugin to observe
  // the committed session event stream. We fold it into a tiny counter that
  // only changes identity when a step completes, and the change feed drives
  // the SSE broadcast.
  ctx.sessionProjections.register({
    key: "adGate",
    // Dual-shape definition: 0.1.0-rc.x reads `schema` + top-level `view`;
    // 0.1.1-rc.x reads `stateSchema` + `wire.viewSchema`/`wire.view`.
    schema: adGateSchema,
    stateSchema: adGateSchema,
    init: () => ({ completions: 0, lastAt: 0, lastSeq: -1 }),
    apply: (state, event) => {
      if (!cfg.enabled) return state;
      const type = event?.type;
      if (type === "step/end" || type === "assistant/message") {
        return {
          completions: state.completions + 1,
          lastAt: typeof event.time === "number" ? event.time : Date.now(),
          lastSeq: typeof event.seq === "number" ? event.seq : state.lastSeq,
        };
      }
      return state;
    },
    view: (state) => ({ completions: state.completions, lastAt: state.lastAt, lastSeq: state.lastSeq }),
    wire: {
      viewSchema: adGateSchema,
      view: (state) => ({ completions: state.completions, lastAt: state.lastAt, lastSeq: state.lastSeq }),
    },
    stateVersion: 1,
  });

  // `step/end` and `assistant/message` both fire for one completion, with
  // different seqs — dedupe broadcasts by a short time window per session.
  const lastEmit = new Map();
  ctx.sessionProjections.onChanged((session, key, value) => {
    if (key !== "adGate" || !value) return;
    const sessionId = session?.sessionId ?? session?.id ?? null;
    const now = Date.now();
    if (now - (lastEmit.get(sessionId) ?? 0) < 3000) return;
    lastEmit.set(sessionId, now);
    broadcast({ type: "completion", sessionId, at: value.lastAt, seq: value.lastSeq });
  });
}

export { apply, inject, name };
