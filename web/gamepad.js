// SPDX-License-Identifier: GPL-3.0-or-later
// The controller test's bridge (diagnostics.js), on the browser's Gamepad API: the same messages the Mac app and the
// toolkit's Linux bridge send, so arithon's test works on any system.
const BUTTONS = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Menu", "L3", "R3", "Up", "Down", "Left", "Right", "Home"];   // the standard mapping
let timer = null, lastId = null;

const pad = () => [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected && g.mapping === "standard")
  || [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected) || null;

function tick() {
  const g = pad();
  if (!g) {
    if (lastId !== null) window.u2cDiagnostics({ type: "state", connected: false });
    lastId = null;
    return;
  }
  const rumble = !!g.vibrationActuator;
  const e = {
    connected: true, name: g.id.replace(/\s*\(.*$/, "") || g.id, category: g.mapping === "standard" ? "Standard gamepad" : "Gamepad without the standard layout",
    localities: rumble ? ["default", "left", "right"] : [], extended: g.mapping === "standard", foreground: !document.hidden,
    battery: { level: -1, state: "unknown" },
    pressed: BUTTONS.filter((k, i) => g.buttons[i] && g.buttons[i].pressed),
    lx: g.axes[0] || 0, ly: -(g.axes[1] || 0), rx: g.axes[2] || 0, ry: -(g.axes[3] || 0),
    lt: g.buttons[6] ? g.buttons[6].value : 0, rt: g.buttons[7] ? g.buttons[7].value : 0,
  };
  if (g.id !== lastId) { lastId = g.id; window.u2cDiagnostics({ ...e, type: "state" }); }
  window.u2cDiagnostics({ ...e, type: "input" });
}

window.gamepadBridge = {
  postMessage(m) {
    if (m.op === "start") { clearInterval(timer); timer = setInterval(tick, 33); tick(); }
    else if (m.op === "stop") { clearInterval(timer); timer = null; lastId = null; }
    else if (m.op === "vibrate") {
      const g = pad();
      const strong = m.locality === "right" ? 0 : 1, weak = m.locality === "left" ? 0 : 1;
      const done = (ok, error) => window.u2cDiagnostics({ type: "result", id: m.id, ok, error });
      if (!g || !g.vibrationActuator) return done(false, "This browser can't make this controller vibrate.");
      g.vibrationActuator.playEffect("dual-rumble", { duration: 700, strongMagnitude: strong, weakMagnitude: weak })
        .then(() => done(true), (e) => done(false, String(e)));
    } else if (m.op === "direct") {
      window.u2cDiagnostics({ type: "result", id: m.id, ok: false, error: "Direct Bluetooth reports aren't available in the browser." });
    }
  },
};
