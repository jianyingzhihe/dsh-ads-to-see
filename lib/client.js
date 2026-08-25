// dsh-ad-gate — browser half: fullscreen spoof-ad overlay with a countdown.
//
// Loaded through the dsh client module system (window.__ModuleLoader__).
// No React, no slot usage, no injected services: the module fetches its
// config from the host route `/ad-gate/config` and subscribes to
// `/ad-gate/stream` (SSE). Every `completion` frame shows one ad; ads queue
// up if the model finishes several steps in a row. Deliberately avoids
// backticks/template literals so this file survives any bundling pipeline.
window.__ModuleLoader__.load({
  id: "dsh-ads-to-see",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    var STYLE = [
      "position:fixed;inset:0;z-index:2147483000;",
      "background:rgba(4,8,16,.97);",
      "display:flex;flex-direction:column;align-items:center;justify-content:center;",
      "gap:18px;color:#e6edf3;text-align:center;padding:24px;",
      "font-family:-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;",
      "cursor:not-allowed;",
    ].join("");

    function el(tag, style, text) {
      var node = document.createElement(tag);
      node.style.cssText = style;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function adOverlay(cfg, left) {
      var overlay = el("div", STYLE);
      overlay.setAttribute("data-ad-gate", "1");

      var emoji = el("div", "font-size:64px;line-height:1;", "\u{1F96C}");
      var badge = el("div", "font-size:11px;letter-spacing:.3em;color:#8b949e;text-transform:uppercase;", "Advertisement \u00b7 \u5e7f\u544a");
      var title = el("div", "font-size:26px;font-weight:700;max-width:520px;", cfg.adTitle);
      var body = el("div", "font-size:15px;color:#9da7b3;max-width:460px;", cfg.adBody);

      var bar = el("div", "width:min(320px,70vw);height:6px;border-radius:3px;background:#21262d;overflow:hidden;");
      var fill = el("div", "height:100%;background:linear-gradient(90deg,#2f81f7,#a371f7);border-radius:3px;transition:width 1s linear;");
      fill.style.width = "0%";
      bar.appendChild(fill);

      var count = el("div", "font-size:15px;color:#e6edf3;font-variant-numeric:tabular-nums;", "");

      overlay.appendChild(emoji);
      overlay.appendChild(badge);
      overlay.appendChild(title);
      overlay.appendChild(body);
      overlay.appendChild(bar);
      overlay.appendChild(count);

      function render(leftNow) {
        var total = cfg.duration;
        count.textContent = "\u8ddd\u79bb\u7ed3\u679c\u53ef\u89c1\u8fd8\u6709 " + leftNow + " \u79d2";
        fill.style.width = Math.round(((total - leftNow) / total) * 100) + "%";
      }
      overlay._render = render;
      render(left);
      return overlay;
    }

    function apply(ctx) {
      var state = {
        cfg: { enabled: false, duration: 30, adTitle: "\u97ed\u83dc\u724c\u7f16\u8bd1\u5668", adBody: "" },
        showing: false,
        queued: 0,
      };

      fetch("/ad-gate/config")
        .then(function (r) { return r.json(); })
        .then(function (cfg) {
          if (cfg && cfg.enabled !== false) {
            state.cfg = {
              enabled: true,
              duration: Math.max(1, Math.round(cfg.duration || 30)),
              adTitle: cfg.adTitle || state.cfg.adTitle,
              adBody: cfg.adBody || state.cfg.adBody,
            };
            connect();
          }
        })
        .catch(function () { /* config route unavailable (headless) — stay silent */ });

      function connect() {
        var es = new EventSource("/ad-gate/stream");
        es.onmessage = function (ev) {
          try {
            var msg = JSON.parse(ev.data);
            if (msg && msg.type === "completion") showAd();
          } catch (e) { /* ignore malformed frames */ }
        };
        // EventSource reconnects automatically; nothing else to do.
      }

      function showAd() {
        state.queued += 1;
        if (state.showing) return;
        runAd();
      }

      function runAd() {
        state.showing = true;
        var left = state.cfg.duration;
        var overlay = adOverlay(state.cfg, left);

        var prevOverflow = document.body.style.overflow;
        var prevFocus = document.activeElement;
        document.body.style.overflow = "hidden";
        if (prevFocus && typeof prevFocus.blur === "function") prevFocus.blur();
        document.body.appendChild(overlay);

        var timer = setInterval(function () {
          left -= 1;
          if (left <= 0) {
            clearInterval(timer);
            overlay.remove();
            document.body.style.overflow = prevOverflow;
            state.showing = false;
            state.queued -= 1;
            if (state.queued > 0) runAd();
          } else if (overlay._render) {
            overlay._render(left);
          }
        }, 1000);
        if (overlay._render) overlay._render(left);
      }
    }

    exports.apply = apply;
    exports.inject = [];
    return module.exports;
  },
});
