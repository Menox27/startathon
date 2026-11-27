"use client";

import { useEffect, useId, useRef, useState } from "react";
import { matchLabel, PROF_STATUS, type Match, type ProfStatus } from "@/lib/api";
import { BUILDING_SHAPES, MAP_SIZE } from "@/lib/campus";
import { useMatchColor } from "@/lib/store";
import { cn } from "@/lib/utils";

type Frame = [x: number, y: number, w: number, h: number];
type Props = {
  /** camera: the map region to show; changes glide over the map in between */
  frame: Frame;
  /** building id -> number of events on the shown day; buildings with > 0 are orange */
  eventCounts: Record<string, number>;
  /** while set, only this building is lit (and glows); everything else is dimmed */
  focusId?: string | null;
  /** people sharing the viewer's faculty / interests, drawn as coloured count bubbles */
  matches?: Record<string, Match[]>;
  /** professors who share their location: shown as initials with a status ring */
  professors?: { id: string; name: string; buildingId: string; status: ProfStatus }[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  marker?: { x: number; y: number } | null;
  badges?: boolean;
  className?: string;
  label: string;
};

const GLIDE_MS = 550;
/** "Prof. Dr. Anna Berger" -> "AB" */
export const initials = (name: string) =>
  name
    .split(" ")
    .filter((w) => !w.endsWith("."))
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Slides the viewBox from the current frame to `frame`, zooming out a little mid-way so the city in between shows. */
function useGlide(ref: React.RefObject<SVGSVGElement | null>, frame: Frame) {
  const current = useRef<Frame>(frame);
  const key = frame.join(",");
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const from = current.current;
    const to = key.split(",").map(Number) as Frame;
    const set = (f: Frame) => {
      current.current = f;
      svg.setAttribute("viewBox", f.join(" "));
    };
    if (from.join(",") === key || matchMedia("(prefers-reduced-motion: reduce)").matches) return set(to);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / GLIDE_MS);
      const e = ease(t);
      const zoom = 1 + 0.35 * Math.sin(Math.PI * t); // widest at the halfway point
      const w = (from[2] + (to[2] - from[2]) * e) * zoom;
      const h = (from[3] + (to[3] - from[3]) * e) * zoom;
      const cx = from[0] + from[2] / 2 + (to[0] + to[2] / 2 - from[0] - from[2] / 2) * e;
      const cy = from[1] + from[3] / 2 + (to[1] + to[3] / 2 - from[1] - from[3] / 2) * e;
      set([cx - w / 2, cy - h / 2, w, h]);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [key, ref]);
}

/** The real THWS map (static base image) with the THWS buildings drawn on top so each can light up on its own. */
export function CampusSvg({ frame, eventCounts, focusId, matches, professors = [], selectedId, onSelect, marker, badges = true, className, label }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^\w-]/g, "");
  const [initialViewBox] = useState(() => frame.join(" "));
  useGlide(svg, frame);
  const matchColor = useMatchColor();

  return (
    // viewBox is owned by useGlide after mount; React only sets the initial one
    <svg ref={svg} viewBox={initialViewBox} className={cn("bg-[#FBFAF7] select-none", className)} role="group" aria-label={label}>
      <defs>
        <filter id={`glow${uid}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        {BUILDING_SHAPES.filter((s) => s.clip).map((s) => (
          <clipPath key={s.id} id={`clip-${s.id}${uid}`}>
            <polygon points={s.clip!.join(" ")} />
          </clipPath>
        ))}
      </defs>
      <image href="/thws-base.svg" width={MAP_SIZE.w} height={MAP_SIZE.h} />

      {BUILDING_SHAPES.map((s) => {
        const events = eventCounts[s.id] ?? 0;
        const hot = focusId ? focusId === s.id : events > 0;
        const glow = focusId === s.id;
        const bubbles = matches?.[s.id] ?? [];
        const selected = selectedId === s.id;
        const clip = s.clip ? `url(#clip-${s.id}${uid})` : undefined;
        return (
          <g
            key={s.id}
            {...(onSelect && {
              role: "button",
              tabIndex: 0,
              "aria-pressed": selected,
              onClick: () => onSelect(s.id),
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(s.id);
                }
              },
            })}
            aria-label={`${s.label}: ${events} ${events === 1 ? "event" : "events"}${bubbles.map((m) => `, ${m.count} ${matchLabel(m)}`).join("")}`}
            className={cn("group focus:outline-none", onSelect && "cursor-pointer")}
          >
            {glow && (
              // blur outside the clip, so split buildings glow past their cut edges
              <g filter={`url(#glow${uid})`} className="bld-glow pointer-events-none">
                <path d={s.d} clipPath={clip} fillRule="evenodd" className="fill-[#FF8A1F]" />
              </g>
            )}
            <path
              d={s.d}
              clipPath={clip}
              fillRule="evenodd"
              strokeLinejoin="round"
              className={cn(
                "transition-[fill-opacity,stroke,stroke-width] duration-300",
                hot ? "fill-[#F07E12] stroke-[#C85F00] [stroke-width:1.4]" : "fill-[#F07E12] [fill-opacity:0.22] stroke-[#C85F00]/40 [stroke-width:1]",
                onSelect && !hot && "group-hover:[fill-opacity:0.4]",
                selected && "stroke-[#2B2A28] [stroke-width:2.4]",
                "group-focus-visible:stroke-[#2B2A28] group-focus-visible:[stroke-width:2.4]",
              )}
            />
            <text
              x={s.at[0]}
              y={s.at[1]}
              textAnchor="middle"
              dominantBaseline="middle"
              className={cn(
                "pointer-events-none text-[7.5px] font-semibold [paint-order:stroke] [stroke-linejoin:round]",
                hot ? "fill-white stroke-[#C85F00] [stroke-width:2]" : "fill-[#7A4A1C] stroke-[#FBFAF7] [stroke-width:2.5]",
              )}
            >
              {s.short}
            </text>
            {bubbles.map((m, i) => (
              <g key={m.key} transform={`translate(${s.at[0] + (i - (bubbles.length - 1) / 2) * 13}, ${s.at[1] + 10.5})`}>
                <title>{`${m.count} · ${matchLabel(m)}`}</title>
                <circle r="5.6" fill={matchColor(m)} className="stroke-white [stroke-width:1]" />
                <text textAnchor="middle" y="2" className="pointer-events-none fill-white text-[5.2px] font-bold tabular-nums">
                  {m.count}
                </text>
              </g>
            ))}
            {hot && events > 0 && badges && (
              <g transform={`translate(${s.at[0]}, ${s.at[1] + (bubbles.length ? 23 : 11)})`} className="pointer-events-none">
                <rect x="-17" y="-5.5" width="34" height="11" rx="5.5" className="fill-white" />
                <text textAnchor="middle" y="2.4" className="fill-[#C85F00] text-[6.5px] font-bold tabular-nums">
                  {events} {events === 1 ? "event" : "events"}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {BUILDING_SHAPES.map((s) => {
        const here = professors.filter((p) => p.buildingId === s.id);
        // a row of avatars just above the building's label, centred
        return here.map((p, i) => (
          <g key={p.id} transform={`translate(${s.at[0] + (i - (here.length - 1) / 2) * 21}, ${s.at[1] - 18})`} className="pointer-events-none">
            <title>{`${p.name}: ${PROF_STATUS[p.status].label}`}</title>
            <circle r="9.5" fill={PROF_STATUS[p.status].color} />
            <circle r="7" className="fill-[#2B2A28] stroke-white [stroke-width:0.9]" />
            <text textAnchor="middle" y="2.2" className="fill-white text-[6px] font-bold">
              {initials(p.name)}
            </text>
          </g>
        ));
      })}

      {marker && (
        <g transform={`translate(${marker.x}, ${marker.y})`} className="pointer-events-none">
          <circle r="8" className="fill-[#2b4fd8]/20" />
          <circle r="3.5" className="fill-[#2b4fd8] stroke-white [stroke-width:1.5]" />
        </g>
      )}
    </svg>
  );
}
