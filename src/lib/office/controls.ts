/**
 * Keyboard and pointer-locked mouse for moving around the office. One set of listeners;
 * whoever is driving the camera reads it once a frame. Click the picture to take the mouse, Esc gives it back.
 */
export function createControls(el: HTMLElement) {
  const keys = new Set<string>();
  const moved = { dx: 0, dy: 0, wheel: 0 }, out = { dx: 0, dy: 0, wheel: 0 };

  const locked = () => document.pointerLockElement === el;
  const onClick = () => { if (!locked()) Promise.resolve(el.requestPointerLock()).catch(() => {}); };
  const onMouse = (e: MouseEvent) => { if (locked()) { moved.dx += e.movementX; moved.dy += e.movementY; } };
  const onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // leave browser shortcuts alone
    keys.add(e.code);
    if (e.code === "Space") e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const onWheel = (e: WheelEvent) => { e.preventDefault(); moved.wheel += e.deltaY; };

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
