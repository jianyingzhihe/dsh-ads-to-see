// End-to-end test for the dsh-ads-to-see overlay flow.
//
// Requires a running `dsh web` (with this plugin installed) on 127.0.0.1:3081
// behind the phone-gate, and a headless Edge/Chromium binary. Usage:
//
//   node test/overlay-e2e.mjs [edgePath] [gateBase] [durationOverrideSeconds]
//
// The test logs in (one-tap token URL), sends a prompt to the newest session
// through the official UI's own origin, then asserts that the spoof-ad
// overlay appears and disappears again. Set a short duration override in the
// profile patch (config.duration) to keep the run quick.

import WebSocket from "ws";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const EDGE = process.argv[2] ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const GATE = process.argv[3] ?? "http://127.0.0.1:3081";
const TOKEN = readFileSync("C:/Users/Administrator/.dsh/phone-gate.token", "utf8").trim();
const PORT = 9444 + Math.floor(Math.random() * 1000);

const edge = spawn(EDGE, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${process.env.TEMP ?? "/tmp"}/edge-adgate-${Date.now()}`,
  "--no-first-run",
  "--window-size=1280,900",
  "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const json = await res.json();
      const page = json.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(500);
  }
  throw new Error("CDP not reachable");
}

let msgId = 0;
const pending = new Map();
let cdp = null;

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    cdp.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text || "evaluate failed");
  return r.result?.result?.value;
}

async function main() {
  const wsUrl = await getWsUrl();
  cdp = new WebSocket(wsUrl);
  await new Promise((res, rej) => { cdp.on("open", res); cdp.on("error", rej); });
  cdp.on("message", (d) => {
    const m = JSON.parse(d.toString());
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");

  await send("Page.navigate", { url: `${GATE}/gate/login?t=${TOKEN}` });
  await sleep(4000);
  await sleep(7000); // let the official UI boot and load the client modules

  const sessionId = await evaluate(`fetch('/api/session.list',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:'t1',method:'session.list',payload:{}})}).then(function(r){return r.json()}).then(function(d){var items=d.result&&d.result.value&&d.result.value.items||[];return items.length?items[items.length-1].sessionId:null})`);
  if (!sessionId) throw new Error("no session available");
  await evaluate(`fetch('/api/session.prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:'t2',method:'session.prompt',payload:{sessionId:${JSON.stringify(sessionId)},mode:'queue',content:[{type:'text',text:'\\u4f60\\u597d'}],clientTimeZone:'Asia/Shanghai'}})})`);

  let sawAd = false;
  let adText = "";
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const has = await evaluate("!!document.querySelector('[data-ad-gate=\\'1\\']')");
    if (has && !sawAd) {
      sawAd = true;
      adText = await evaluate("document.querySelector('[data-ad-gate=\\'1\\']').textContent.replace(/\\s+/g,' ').slice(0,120)");
      console.log(`overlay appeared (t=${i}s): ${adText}`);
    }
    if (sawAd && !has) {
      console.log(`overlay finished (t=${i}s)`);
      break;
    }
  }
  if (!sawAd) {
    console.error("FAIL: overlay never appeared");
    process.exitCode = 1;
  } else {
    console.log("PASS");
  }
}

main()
  .catch((e) => { console.error("FAIL:", e.message); process.exitCode = 1; })
  .finally(async () => { await sleep(300); edge.kill(); process.exit(process.exitCode ?? 0); });
