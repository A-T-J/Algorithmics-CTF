/**
 * Keyboard and pointer-locked mouse for moving around the office. One set of listeners;
 * whoever is driving the camera reads it once a frame. Click the picture to take the mouse, Esc gives it back.
 * Disabled (an office built in the background, not on screen yet), it ignores everything.
 */
export function createControls(el: HTMLElement, enabled = true) {
  const keys = new Set<string>();
  let on = enabled;
  const moved = { dx: 0, dy: 0, wheel: 0 }, out = { dx: 0, dy: 0, wheel: 0 };

  const locked = () => document.pointerLockElement === el;
  const onClick = () => { if (on && !locked()) Promise.resolve(el.requestPointerLock()).catch(() => {}); };
  const onMouse = (e: MouseEvent) => { if (on && locked()) { moved.dx += e.movementX; moved.dy += e.movementY; } };
  // typing into the CTF's editor (or any field) is not walking: no keys held, Space not swallowed
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");
  };
  const onDown = (e: KeyboardEvent) => {
    if (!on || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;   // leave browser shortcuts and text fields alone
    keys.add(e.code);
    if (e.code === "Space") e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const onWheel = (e: WheelEvent) => { if (!on) return; e.preventDefault(); moved.wheel += e.deltaY; };

  el.addEventListener("click", onClick);
  el.addEventListener("wheel", onWheel, { passive: false });
  addEventListener("mousemove", onMouse);
  addEventListener("keydown", onDown);
  addEventListener("keyup", onUp);
  addEventListener("blur", onBlur);

  return {
    held: (...codes: string[]) => codes.some(c => keys.has(c)),
    /** mouse movement (px) and wheel since the last call; the object is reused */
    take() {
      Object.assign(out, moved);
      moved.dx = moved.dy = moved.wheel = 0;
      return out;
    },
    setEnabled(v: boolean) {
      on = v;
      keys.clear();
      moved.dx = moved.dy = moved.wheel = 0;
    },
    /** give the mouse back (sitting down at the PC) */
    release() { if (locked()) document.exitPointerLock(); },
    dispose() {
      if (locked()) document.exitPointerLock();
      el.removeEventListener("click", onClick);
      el.removeEventListener("wheel", onWheel);
      removeEventListener("mousemove", onMouse);
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", onBlur);
    },
  };
}

export type Controls = ReturnType<typeof createControls>;
