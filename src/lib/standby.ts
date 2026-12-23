/*
 * A 3D view built ahead of time, in a hidden layer over the page, waiting for the page that shows it
 * to take it (office/standby.ts, game/standby.ts). One at a time; unwanted for a while, it is thrown away.
 */

interface Spot<T> {
  host: HTMLDivElement;
  view: Promise<T>;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export function createParking<T extends { dispose(): void }>(keepMs = 30_000) {
  let spot: Spot<T> | null = null;

  return {
    /** Build one with `make` in a hidden full-window layer, unless one is parked already (which is kept). */
    park(make: (host: HTMLDivElement) => Promise<T>): Promise<T> {
      if (spot) {
        clearTimeout(spot.timer);
        return spot.view;
      }
      const host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      Object.assign(host.style, { position: "fixed", inset: "0", visibility: "hidden", pointerEvents: "none", zIndex: "-1" });
      document.body.appendChild(host);
      const s: Spot<T> = { host, view: make(host), timer: undefined };
      spot = s;
      s.view.catch(() => { if (spot === s) { spot = null; host.remove(); } });
      return s.view;
    },

    /** The parked view, if any (still building, maybe). */
    get parked(): Promise<T> | null { return spot?.view ?? null; },

    /** Take the parked view away to show it; call `done` once it has moved out of the hidden layer. */
    take(): { view: Promise<T>; done: () => void } | null {
      const s = spot;
      if (!s) return null;
      spot = null;
      clearTimeout(s.timer);
      return { view: s.view, done: () => s.host.remove() };
    },

    /** The page that wanted it is closing: keep it `keepMs` for the next one, then throw it away. */
    release() {
      const s = spot;
      if (!s) return;
      clearTimeout(s.timer);
      s.timer = setTimeout(() => {
        if (spot !== s) return;
        spot = null;
        s.view.then(v => v.dispose(), () => {});
        s.host.remove();
      }, keepMs);
    },
  };
}
