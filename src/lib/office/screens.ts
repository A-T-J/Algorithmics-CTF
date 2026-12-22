import * as THREE from "three";

const CODE = `# invoice_report.py
# TODO: ask ADAM to do this

def total(invoices):
    s = 0
    for inv in invoices:
        s += inv.amount
    return s

print(total(load("march.csv")))
`;

/** The neutral tube in interact mode: no login, just an invitation. */
const IDLE = ["ALGO HEIST", "", "ARTIFICIALSLOP OS 3.1", "", "$ PRESS E"];
/** Typed out while you sit down, inside the band the CTF's page will cover when it takes over the glass. */
const BOOT = ["ALGO HEIST", "", "> connecting to the vault...", "> cameras online", "", "$ python heist.py"];
const BOOT_TOP = 104;

const terminal = (name: string) => [
  "ARTIFICIALSLOP OS 3.1",
  "",
  `login: ${name.toLowerCase()}`,
  "password: ********",
  "Last login: yesterday 18:42",
  "",
  `Welcome back, ${name}.`,
  "You have 1 new message.",
  "",
  "$ ",
];

/**
 * His screen. `monitor` is the 640x480 picture on the 3D CRT. `desk` is the same terminal at full
 * window size, drawn in the red channel as brightness for the tube shader.
 * `idle` swaps the typing code for a neutral terminal (the walk-to-PC flow).
 */
export function createScreens(font: string, idle = false) {
  const monitorCanvas = document.createElement("canvas");
  monitorCanvas.width = 640;
  monitorCanvas.height = 480;
  const monitor = new THREE.CanvasTexture(monitorCanvas);
  monitor.colorSpace = THREE.SRGBColorSpace;

  const deskCanvas = document.createElement("canvas");
  let desk = new THREE.CanvasTexture(deskCanvas);
  let VW = 1, VH = 1, PR = 1;

  let codeN = 0, codeNext = 0, typingUntil = 0;
  let lines: string[] | null = null, shown = 0, blink = true, blinkAt = 0;

  function drawMonitor() {
    const g = monitorCanvas.getContext("2d")!, w = 640, h = 480;
    g.fillStyle = "#03100a"; g.fillRect(0, 0, w, h);
    g.font = `30px ${font}`; g.textBaseline = "top";
    g.shadowColor = "rgba(109,255,142,.6)"; g.shadowBlur = 6;
    const rows = lines ?? (idle ? IDLE : null);
    if (rows) {
      let left = lines ? shown : Number.POSITIVE_INFINITY;
      const x0 = lines === BOOT ? 60 : 44, y0 = lines === BOOT ? BOOT_TOP : 40;
      rows.forEach((l, i) => {
        const part = l.slice(0, Math.max(0, left)); left -= l.length + 1;
        g.fillStyle = i === 0 ? "#d4ffdd" : "#6dff8e";
        g.fillText(part, x0, y0 + i * 34);
      });
      const last = rows.length - 1;
      if (left >= 0 && blink) { g.fillStyle = "#d4ffdd"; g.fillRect(x0 + g.measureText(rows[last]).width, y0 + last * 34 + 2, 13, 26); }
    } else {
      const code = CODE.slice(0, codeN).split("\n");
      code.forEach((l, i) => {
        g.fillStyle = "#1f6b37"; g.fillText(String(i + 1).padStart(2, " "), 24, 30 + i * 34);
        g.fillStyle = l.trimStart().startsWith("#") ? "#3fae61" : "#6dff8e";
        g.fillText(l, 76, 30 + i * 34);
      });
      if (blink) { g.fillStyle = "#d4ffdd"; g.fillRect(76 + g.measureText(code[code.length - 1]).width, 30 + (code.length - 1) * 34 + 2, 13, 26); }
    }
    g.shadowBlur = 0;
    g.fillStyle = "rgba(0,0,0,.28)";
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    monitor.needsUpdate = true;
  }

  function drawDesk() {
    const g = deskCanvas.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#000"; g.fillRect(0, 0, deskCanvas.width, deskCanvas.height);
    g.setTransform(PR, 0, 0, PR, 0, 0);
    if (lines) {
      const fs = Math.round(VH * 0.05), lh = fs * 1.15, x0 = VW * 0.12, y0 = VH * 0.13;
      g.font = `${fs}px ${font}`; g.textBaseline = "top";
      let left = shown;
      lines.forEach((l, i) => {
        const part = l.slice(0, Math.max(0, left)); left -= l.length + 1;
        g.fillStyle = i === 0 ? "rgb(255,0,0)" : "rgb(190,0,0)";
        g.fillText(part, x0, y0 + i * lh);
      });
      if (left >= 0 && blink) { g.fillStyle = "rgb(255,0,0)"; g.fillRect(x0 + g.measureText("$ ").width, y0 + 9 * lh + fs * 0.08, fs * 0.45, fs * 0.84); }
      g.fillStyle = "rgb(95,0,0)";
      g.fillText("Enter  start the heist      Esc  back to the office", x0, VH * 0.86);
    }
    desk.needsUpdate = true;
  }

  return {
    monitor,
    get desk() { return desk; },
    /** he is typing right now (drives his hands) */
    typing: (now: number) => now < typingUntil,

    resize(w: number, h: number, pr: number) {
      VW = w; VH = h; PR = pr;
      deskCanvas.width = Math.round(w * pr);
      deskCanvas.height = Math.round(h * pr);
      desk.dispose();
      desk = new THREE.CanvasTexture(deskCanvas);
      drawDesk();
    },
    redraw() { drawMonitor(); drawDesk(); },

    /** switch from his code to the login typing itself out */
    signIn(name: string) { lines = terminal(name); shown = 0; drawMonitor(); drawDesk(); },
    signOut() { lines = null; drawMonitor(); drawDesk(); },
    /** interact: the boot lines start typing (pass the time to update as `typedSince`) */
    boot() { lines = BOOT; shown = 0; drawMonitor(); },
    /** interact: back to the idle invitation */
    idle() { lines = null; drawMonitor(); },

    update(now: number, typedSince: number | null) {
      if (now - blinkAt > 0.53) { blink = !blink; blinkAt = now; drawMonitor(); if (lines) drawDesk(); }
      if (lines && typedSince !== null) {
        const n = Math.floor(Math.max(0, now - typedSince - 0.35) * 38);
        if (n !== shown) { shown = n; drawMonitor(); drawDesk(); }
        return;
      }
      if (idle) return;                              // interact mode never types his code
      if (now < codeNext) return;
      codeN++;
      if (codeN > CODE.length) { codeN = 0; codeNext = now + 2.5; drawMonitor(); return; }
      const ch = CODE[codeN - 1];
      codeNext = now + (ch === "\n" ? 0.5 + Math.random() * 1.2 : 0.05 + Math.random() * 0.11);
      if (ch !== "\n") typingUntil = now + 0.22;
      drawMonitor();
    },

    dispose() { monitor.dispose(); desk.dispose(); },
  };
}

export type Screens = ReturnType<typeof createScreens>;
