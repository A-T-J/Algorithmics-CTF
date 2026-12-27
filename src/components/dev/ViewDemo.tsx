"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Mesh, MeshBasicMaterial, Texture } from "three";
import Button from "@/components/crt/Button";
import { asset } from "@/lib/assets";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeHandle } from "@/lib/office/engine";
import { loadPlayer } from "@/lib/storage";
import found from "./view-candidates.json";

/** One picture, cut by scripts/bake-view.mjs into public/assets/views. */
interface View { file: string; name: string; note: string; by: string; licence: string; url: string }
const VIEWS = found as View[];

/** where to look from: x, y, z of the eye, then of what it looks at */
const SPOTS = {
  "from the desks": [-1.3, 1.74, 2.75, -1.3, 1.5, -12],
  "halfway": [-1.3, 1.65, -6.5, -1.3, 1.5, -12.6],
  "at the glass": [-0.1, 1.6, -12.1, -0.1, 1.5, -30],
  "looking down": [-0.1, 1.65, -12.25, -0.1, -8, -22],
} as const;
type Look = (...at: number[]) => void;
/** the engine's own tool for this; it is only there in development */
const look = () => (window as { __office?: { view: Look } }).__office?.view;

/** /dev/view: the real office, and every candidate for what is outside its windows. */
export default function ViewDemo() {
  const host = useRef<HTMLDivElement>(null);
  const show = useRef<((file: string) => Promise<void>) | null>(null);
  const [on, setOn] = useState(0);
  const [ready, setReady] = useState(false);
  const [canJump, setCanJump] = useState(false);
  const [menu, setMenu] = useState(true);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false, office: OfficeHandle | null = null, latest = "";
    const loaded = new Map<string, Promise<Texture>>();
    // one task later, so React's development double effect doesn't build the office twice
    const t = setTimeout(async () => {
      const [THREE, { createOffice }, fontsModule, { VIEW }] = await Promise.all([
        import("three"), import("@/lib/office/engine"), import("@/lib/office/fonts"), import("@/lib/office/props/exterior"),
      ]);
      const fonts = fontsModule.officeFonts();
      await fontsModule.loadOfficeFonts(fonts);
      if (cancelled) return;
      const me = crewMember(loadPlayer()?.character);
      office = createOffice(el, { fonts, explore: true, fly: true, crew: { id: me.id, female: me.female } });
      if (!(await office.built.then(() => true, () => false)) || cancelled) return;
      const material = (office.scene.getObjectByName(VIEW) as Mesh).material as MeshBasicMaterial;
      show.current = async file => {
        latest = file;
        if (!loaded.has(file)) loaded.set(file, new THREE.TextureLoader().loadAsync(asset(`/assets/views/${file}`)).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }));
        const map = await loaded.get(file)!;
        if (!cancelled && latest === file) material.map = map;
      };
      if (VIEWS.length) await show.current(VIEWS[0].file).catch(() => {});
      setCanJump(!!look());
      look()?.(...SPOTS["at the glass"]);
      setReady(true);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      show.current = null;
      for (const p of loaded.values()) void p.then(t => t.dispose(), () => {});
      office?.dispose();
    };
  }, []);

  // H opens the menu and gives the mouse back to click in it; H again closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyH" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (document.pointerLockElement) { document.exitPointerLock(); setMenu(true); } else setMenu(m => !m);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (ready && VIEWS[on]) void show.current?.(VIEWS[on].file).catch(() => {}); }, [on, ready]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {menu ? (
        <aside className="bg-crt text-ph" style={PANEL}>
          <p>{!ready ? "Building the office..." : VIEWS.length ? "Click a picture to see it outside." : "No pictures yet."}</p>
          <ul>
            {VIEWS.map((view, i) => (
              <li key={view.file}>
                <button type="button" aria-pressed={i === on} className={i === on ? "inverse" : "hover:text-ph-hi"} style={ITEM} onClick={e => { setOn(i); e.currentTarget.blur(); }}>
                  {i === on ? "[x] " : "[ ] "}{view.name}
                </button>
              </li>
            ))}
          </ul>
          {VIEWS[on] && <p className="text-ph-dim">{VIEWS[on].note}<br />Photo: {VIEWS[on].by}, {VIEWS[on].licence}</p>}
          {canJump && (
            <div style={{ display: "flex", flexWrap: "wrap" }}>
              {Object.entries(SPOTS).map(([name, at]) => <Button key={name} disabled={!ready} onClick={e => { look()?.(...at); e.currentTarget.blur(); }}>{name}</Button>)}
            </div>
          )}
          <p className="text-ph-dim">Click the office to look round. V: walk or fly. H: close this menu.</p>
        </aside>
      ) : <p className="text-ph" style={HINT}>[H] MENU</p>}
    </div>
  );
}

// inline styles: a development page, and new utility classes can be missing from the cached CSS
const PANEL: CSSProperties = {
  position: "absolute", right: 12, bottom: 12, width: 380, zIndex: 20, padding: "12px 16px",
  display: "flex", flexDirection: "column", gap: 10, fontFamily: "var(--font-vt323), monospace", fontSize: 20, lineHeight: 1.2,
};
const HINT: CSSProperties = {
  position: "absolute", right: 16, bottom: 12, pointerEvents: "none",
  font: "22px/1.2 var(--font-vt323), monospace", textShadow: "0 1px 3px rgb(0 0 0 / 0.9)",
};
const ITEM: CSSProperties = { width: "100%", textAlign: "left", padding: "0 0.7ch", cursor: "pointer", whiteSpace: "pre", outline: "none" };
