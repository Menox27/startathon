"use client";

import { MapPin, ShieldCheck } from "lucide-react";
import { matchLabel, PROF_STATUS, type Match, type ProfStatus, type User } from "@/lib/api";
import { BUILDING_LABEL, BUILDING_SHAPES, CAMPUSES, SIM_LOCATIONS } from "@/lib/campus";
import { sharesLocation, useBuildings, useCurrentBuilding } from "@/lib/queries";
import { useCampusStore, useMatchColor } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Card } from "./ui/card";
import { NativeSelect } from "./ui/input";
import { Switch } from "./ui/switch";

export function ConnectPanel({ user }: { user: User }) {
  const { connectEnabled, setConnectEnabled, simLocation, setSimLocation, campus, selectBuilding, profStatus, setProfStatus } = useCampusStore();
  const here = useCurrentBuilding(user.role);
  const buildings = useBuildings();
  const matches = Object.fromEntries((buildings.data ?? []).map((b) => [b.id, b.matches]));
  const isProf = user.role === "PROFESSOR";

  return (
    <Card className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-4 px-5 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Connect</h2>
        {isProf && (
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
            Show me on the map
            <Switch checked={connectEnabled} onCheckedChange={setConnectEnabled} aria-label="Show me on the map" />
          </label>
        )}
      </div>

      <p className="flex gap-2 px-5 pt-2 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        {isProf
          ? "Students see your name, your building and your status. Switching off removes you from the map immediately."
          : user.role === "STUDENT"
            ? "You agreed to this when signing in: only the building you're in is shared, anonymously. You see how many people share your faculty or interests – from 3 people up."
            : "You see how many people in each building share your faculty or interests – from 3 people up."}
      </p>

      {isProf && (
        <div className="mx-5 mt-4 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Your status">
          {(Object.keys(PROF_STATUS) as ProfStatus[]).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={profStatus === s}
              onClick={() => setProfStatus(s)}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl px-2 py-2.5 text-center text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                profStatus === s ? "bg-white shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-white/60",
              )}
            >
              <span className="h-4 w-4 rounded-full border-[3px] bg-[#2B2A28]" style={{ borderColor: PROF_STATUS[s].color }} aria-hidden />
              {PROF_STATUS[s].label}
            </button>
          ))}
          <p className="col-span-3 px-1 pt-1 text-xs text-muted-foreground">{PROF_STATUS[profStatus].hint}</p>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-4 p-5 pt-4">
        {sharesLocation(user.role) && (!isProf || connectEnabled) && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/60 p-2 pl-3 ring-1 ring-border">
            <MapPin className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">{here ? `${isProf ? "Visible in" : "You're in"} ${BUILDING_LABEL[here]}` : "Not in a building – nothing is shared"}</span>
            <NativeSelect aria-label="GPS simulator" value={simLocation} onChange={(e) => setSimLocation(e.target.value)} className="ml-auto h-8 w-auto text-xs">
              {Object.entries(SIM_LOCATIONS).map(([k, l]) => (
                <option key={k} value={k}>
                  GPS sim: {l.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          <p className="mb-1 text-sm font-medium">Right now on {CAMPUSES[campus].label}</p>
          <ul>
            {BUILDING_SHAPES.filter((b) => b.campus === campus).map((b) => {
              const like = matches[b.id] ?? [];
              return (
                <li key={b.id}>
                  <button
                    onClick={() => selectBuilding(b.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-left text-sm hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className={cn(here === b.id && "font-medium")}>
                      {b.label}
                      {here === b.id && <span className="text-primary"> · you</span>}
                    </span>
                    {like.length ? (
                      <span className="flex flex-wrap justify-end gap-1">
                        {like.map((m) => (
                          <MatchChip key={m.key} match={m} />
                        ))}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">nobody like you</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Card>
  );
}

/** Count of people sharing one of the viewer's attributes, in that attribute's map colour. */
export function MatchChip({ match: m }: { match: Match }) {
  const matchColor = useMatchColor();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 py-0.5 pr-2 pl-0.5 text-xs ring-1 ring-border" title={`${m.count} people: ${matchLabel(m)}`}>
      <span className="flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white tabular-nums" style={{ background: matchColor(m) }}>
        {m.count}
      </span>
      {matchLabel(m)}
    </span>
  );
}
