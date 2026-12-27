import type { ReactNode } from "react";

// each camera's name sits at the corner of its quarter, next to the centre of the screen
const CORNERS = [
  "right-[calc(50%+10px)] bottom-[calc(50%+8px)]", "left-[calc(50%+10px)] bottom-[calc(50%+8px)]",
  "right-[calc(50%+10px)] top-[calc(50%+8px)]", "left-[calc(50%+10px)] top-[calc(50%+8px)]",
];
// where what AlgoBot says goes in the live quarter: under the brief in the top ones, over the lock in the bottom ones
const CAPTION = ["left-[3%] top-[27%]", "left-[53%] top-[27%]", "left-[3%] top-[56%]", "left-[53%] top-[56%]"];

/**
 * What is written over the security cameras: four rooms on one CRT (or the one picked with camera.show(), alone),
 * the live one labelled in inverse video, what AlgoBot says there, and the playback's speed (`osd`, from the
 * director). The picture is the children's.
 */
export default function CameraView({ names, room, solo = null, osd, say, children }: {
  names: readonly string[];
  /** the live one */
  room: number;
  /** the one camera on the screen; null: all four */
  solo?: number | null;
  osd: string;
  say: string;
  children: ReactNode;
}) {
  return (
    <>
      {children}
      <ol aria-label="Security cameras" className="pointer-events-none absolute inset-0 z-[1]">
        {names.map((name, i) => (solo === null || i === solo) && (
          <li key={name} aria-current={i === room || undefined} className={`osd absolute px-[0.8ch] ${solo === null ? CORNERS[i] : "bottom-2.5 left-[3%]"} ${i === room ? "inverse shadow-none" : "bg-crt/70 text-ph-dim"}`}>
            {i + 1} {name.toLowerCase()}
          </li>
        ))}
      </ol>
      {osd && <p aria-hidden="true" className="osd pointer-events-none absolute top-2 right-3 z-[3] bg-crt/80 px-[0.8ch] text-ph-hi">{osd === "PLAY" ? "▶ PLAY" : osd === "SKIP" ? "▶▶| SKIP" : `▶▶ ${osd}`}</p>}
      {say && (
        <p aria-live="polite" className={`osd pointer-events-none absolute z-[3] max-w-[44%] bg-crt/90 px-[1ch] text-ph-hi ${CAPTION[solo === null ? room : 0]}`}>
          ALGOBOT&gt; {say}
        </p>
      )}
    </>
  );
}
