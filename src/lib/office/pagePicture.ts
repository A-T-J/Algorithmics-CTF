/*
 * A picture of a page, for the monitor on your desk: the CTF is on it whenever you look, and it is
 * the same page the camera then dives into (sitting.ts lays the real one over it).
 *
 * The browser has no way to draw HTML into a texture, so this paints it again on a canvas from the
 * page's own layout: every box, border, word and picture where the browser put it. Only what the
 * green screen uses is here (flat colours, borders, text, canvases). A few ms, and only when asked.
 */

type Ctx = CanvasRenderingContext2D;

const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\))$/;
const z = (el: Element) => Number(getComputedStyle(el).zIndex) || 0;

/** Sent to a canvas before it is copied: WebGL only keeps its picture until the end of the frame, so its owner draws it again. */
export const REDRAW = "redraw";

/** Paint `root` (a page that has a layout, hidden or not) over the w x h pixels at g's origin. */
export function paintPage(root: HTMLElement, g: Ctx, w: number, h: number) {
  const { transform } = root.style;
  root.style.transform = "none";                   // it may still lie on the glass: measure it flat
  const page = root.getBoundingClientRect();
  if (page.width && page.height) {
    g.save();
    g.beginPath(); g.rect(0, 0, w, h); g.clip();
    g.scale(w / page.width, h / page.height);
    g.translate(-page.left, -page.top);
    for (const child of root.children) paintElement(g, child);   // not root itself: it is faded out while you walk
    paintTube(g, page);
    g.restore();
  }
  root.style.transform = transform;
}

/**
 * What makes it a CRT and not a flat screen (Screen.tsx): scan lines, and darker corners. The lines are twice
 * as coarse as the page's: on a monitor this small, the real ones would blur into a plain grey.
 */
function paintTube(g: Ctx, page: DOMRect) {
  g.fillStyle = "rgba(0,0,0,0.4)";
  for (let y = page.top; y < page.bottom; y += 6) g.fillRect(page.left, y + 4, page.width, 2);
  const corners = g.createRadialGradient(0, 0, 0.62, 0, 0, 1);
  corners.addColorStop(0, "rgba(0,0,0,0)");
  corners.addColorStop(1, "rgba(0,0,0,0.55)");
  g.save();
  g.translate(page.left + page.width * 0.5, page.top + page.height * 0.45);
  g.scale(page.width * 0.5 * Math.SQRT2, page.height * 0.55 * Math.SQRT2);
  g.fillStyle = corners;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

/** The phosphor's glow, stronger than on the page: from across the desk it is most of what you see of the text. */
const GLOW = "rgba(109,255,142,0.85)";

function paintElement(g: Ctx, el: Element) {
  const s = getComputedStyle(el);
  // the whole page may be hidden; what counts is what hides itself (CodeMirror's spare line number)
  if (s.display === "none" || s.opacity === "0" || (el as HTMLElement).style?.visibility === "hidden") return;
  const r = el.getBoundingClientRect();
  g.save();
  if (r.width && r.height) {
    const round = parseFloat(s.borderTopLeftRadius) || 0;
    if (!CLEAR.test(s.backgroundColor)) {
      g.fillStyle = s.backgroundColor;
      if (s.boxShadow.includes("109, 255, 142")) { g.shadowColor = GLOW; g.shadowBlur = 12; }   // a lit block (inverse)
      g.beginPath(); g.roundRect(r.left, r.top, r.width, r.height, round); g.fill();
      g.shadowBlur = 0;
    }
    const line = parseFloat(s.borderTopWidth) || 0;
    if (line && s.borderTopStyle !== "none") {
      g.strokeStyle = s.borderTopColor;
      g.lineWidth = line;
      g.strokeRect(r.left + line / 2, r.top + line / 2, r.width - line, r.height - line);
    }
    if (el instanceof HTMLCanvasElement) {
      el.dispatchEvent(new Event(REDRAW));
      if (el.width && el.height) g.drawImage(el, r.left, r.top, r.width, r.height);
    }
    if (s.overflowX !== "visible") { g.beginPath(); g.roundRect(r.left, r.top, r.width, r.height, round); g.clip(); }
  }
  for (const node of el.childNodes) if (node instanceof Text) paintText(g, node, s);
  // boxes in the order they stack: the ones lifted above the others last
  for (const child of [...el.children].sort((a, b) => z(a) - z(b))) paintElement(g, child);
  g.restore();
}

const range = typeof document === "undefined" ? null : document.createRange();

function paintText(g: Ctx, node: Text, s: CSSStyleDeclaration) {
  if (!range || !node.data.trim()) return;
  g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  g.fillStyle = s.color;
  g.letterSpacing = s.letterSpacing === "normal" ? "0px" : s.letterSpacing;
  if (s.textShadow !== "none") { g.shadowColor = GLOW; g.shadowBlur = 10; } else g.shadowBlur = 0;
  const up = g.measureText("M").fontBoundingBoxAscent;
  for (const word of node.data.matchAll(/[^\s-]+-*|-+/g)) {   // piece by piece: the browser decided where the lines break
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const at = range.getClientRects()[0];
    if (at) g.fillText(word[0], at.left, at.top + up);
  }
  g.shadowBlur = 0;
}
