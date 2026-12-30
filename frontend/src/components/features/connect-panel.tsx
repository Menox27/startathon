"use client";

import { MapPin, ShieldCheck } from "lucide-react";
import { matchLabel, type Match, type User } from "@/lib/api";
import { BUILDING_LABEL, BUILDING_SHAPES, CAMPUSES, SIM_LOCATIONS } from "@/lib/campus";
import { sharesLocation, useBuildings, useCurrentBuilding } from "@/lib/queries";
import { useCampusStore, useMatchColor } from "@/lib/store";
import { cn } from "@/lib/utils";
import { MatchesCard } from "./matches-card";
import { ProfessorStatusCard } from "./professor-status";
import { Card } from "../ui/card";
import { NativeSelect } from "../ui/input";

export function ConnectPanel({ user }: { user: User }) {
  const { simLocation, setSimLocation, campus, selectBuilding } = useCampusStore();
  const here = useCurrentBuilding(user.role);
  const buildings = useBuildings();
  const matches = Object.fromEntries((buildings.data ?? []).map((b) => [b.id, b.matches]));
  const isProf = user.role === "PROFESSOR";

  return (
    <Card className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-4 px-5 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Connect</h2>
      </div>

      <p className="flex gap-2 px-5 pt-2 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        {isProf
          ? "Hidden by default. Once you publish a status, students see your name, building and status until the time you chose runs out."
          : user.role === "STUDENT"
            ? "Sharing is off until you press \"Share my presence for 2 hours\" on the dashboard. Then only your building is shared, anonymously, for up to two hours. You see how many people share your faculty or interests; counts appear from 5 people up, in steps of 5."
            : "You see how many people in each building share your faculty or interests; counts appear from 5 people up, in steps of 5."}
      </p>

      {isProf && <ProfessorStatusCard dmPolicy={user.dmPolicy} />}
      {user.role === "STUDENT" && <MatchesCard user={user} />}

      <div className="flex min-h-0 flex-1 flex-col gap-4 p-5 pt-4">
        {user.role === "STUDENT" && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/60 p-2 pl-3 ring-1 ring-border">
            <MapPin className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">{here ? `You're in ${BUILDING_LABEL[here]}` : "Not in a building – nothing is shared"}</span>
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
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 py-0.5 pr-2 pl-0.5 text-xs ring-1 ring-border" title={`about ${m.count} people: ${matchLabel(m)}${m.simulated ? " (simulated)" : ""}`}>
      <span className="flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white tabular-nums" style={{ background: matchColor(m) }}>
        {m.count}
      </span>
      {matchLabel(m)}
      {m.simulated && <span className="text-[10px] text-muted-foreground">simulated</span>}
    </span>
  );
}
