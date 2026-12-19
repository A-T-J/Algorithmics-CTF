import { useId } from "react";
import { FILL_LINE, SHEEN, SHEEN_LINE, VANE, VANES } from "@/lib/brand";

const STOPS = ["0%", "55%", "100%"];
const line = ([x1, y1, x2, y2]: readonly number[]) => ({ x1, y1, x2, y2, gradientUnits: "userSpaceOnUse" as const });

/** Artificialslop's logo: a four-colour aperture. */
export default function ArtificialslopLogo({ className = "size-[22px]" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" className={`flex-none ${className}`}>
      <defs>
        <clipPath id={`${id}clip`}><path d={VANE} /></clipPath>
        {VANES.map((stops, i) => (
          <linearGradient key={i} id={`${id}g${i}`} {...line(FILL_LINE)}>
            {stops.map((c, k) => <stop key={k} offset={STOPS[k]} stopColor={c} />)}
          </linearGradient>
        ))}
        <linearGradient id={`${id}sheen`} {...line(SHEEN_LINE)}>
          {SHEEN.map((a, k) => <stop key={k} offset={STOPS[k]} stopColor="#fff" stopOpacity={a} />)}
        </linearGradient>
      </defs>
      <g transform="translate(100 100)">
        {VANES.map((_, i) => (
          <g key={i} transform={`rotate(${i * 90})`}>
            <path d={VANE} fill={`url(#${id}g${i})`} />
            <circle cx="0" cy="40" r="94" fill={`url(#${id}sheen)`} clipPath={`url(#${id}clip)`} />
          </g>
        ))}
      </g>
    </svg>
  );
}
