"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, isToday, parseISO, startOfDay } from "date-fns";
import { enGB } from "date-fns/locale";
import { MessageCircle, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { api, CATEGORY, PROF_STATUS, type CampusEvent, type User } from "@/lib/api";
import { MatchChip } from "./connect-panel";
import { CAMPUSES, SHAPE_BY_ID, type BuildingShape } from "@/lib/campus";
import { overlapsDay, sharesLocation, useBuildings, useEvents } from "@/lib/queries";
import { useCampusStore } from "@/lib/store";
import { useLastDefined } from "@/lib/utils";
import { CampusSvg, initials } from "./campus-svg";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

/** Opens when a building is selected on the map or in the Connect list. */
export function BuildingDialog({ user }: { user: User }) {
  const { selectedBuildingId, selectBuilding } = useCampusStore();
  const current = selectedBuildingId ? SHAPE_BY_ID[selectedBuildingId] : undefined;
  const shape = useLastDefined(current);
  return (
    <Dialog open={!!current} onOpenChange={(o) => !o && selectBuilding(null)}>
      {shape && <BuildingSheet shape={shape} user={user} />}
    </Dialog>
  );
}

function BuildingSheet({ shape, user }: { shape: BuildingShape; user: User }) {
  const qc = useQueryClient();
  const { day, openEvent, selectBuilding, setActiveChat } = useCampusStore();
  const building = useBuildings().data?.find((b) => b.id === shape.id);
  const events = (useEvents().data ?? []).filter(
    (e) => e.buildingId === shape.id && overlapsDay(e, day) && (e.status === "APPROVED" || e.createdBy.id === user.id),
  );
  const professors = building?.professors ?? [];
  const canMessage = sharesLocation(user.role); // DMs exist between students and professors

  const message = useMutation({
    mutationFn: (userId: string) => api<{ id: string }>("/api/chats", { method: "POST", body: { type: "DIRECT", userId } }),
    onSuccess: async ({ id }) => {
      await qc.invalidateQueries({ queryKey: ["chats"] });
      setActiveChat(id);
      selectBuilding(null);
      document.querySelector("[aria-label='Chats']")?.scrollIntoView({ behavior: "smooth" });
    },
  });

  const [bx, by, bw, bh] = shape.box;
  const size = Math.max(bw, bh) * 1.1 + 70;

  return (
    <DialogContent className="max-w-3xl gap-0 p-0 md:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6 p-6 md:p-7">
        <div className="space-y-1.5 pr-8 md:pr-0">
          <p className="text-sm text-muted-foreground">
            {CAMPUSES[shape.campus].label} · {CAMPUSES[shape.campus].street}
          </p>
          <DialogTitle className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance">{shape.label}</DialogTitle>
          <DialogDescription className="text-[15px] text-foreground/80">{building?.description ?? "–"}</DialogDescription>
        </div>

        <section className="space-y-3">
          <h3 className="font-semibold">Professors here</h3>
          {professors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No professor is sharing their location here right now.</p>
          ) : (
            <ul className="space-y-2">
              {professors.map(({ user: p, status, locationNote }) => {
                const s = PROF_STATUS[status];
                return (
                  <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-white/60 p-2.5 ring-1 ring-border">
                    <span
                      aria-hidden
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2B2A28] text-xs font-bold text-white ring-[3px] ring-offset-2"
                      style={{ ["--tw-ring-color" as string]: s.color }}
                    >
                      {initials(p.fullName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.fullName}</span>
                      {locationNote && <span className="block truncate text-xs text-muted-foreground">{locationNote}</span>}
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden />
                        {s.label}
                      </span>
                    </span>
                    {canMessage && status !== "BUSY" && p.id !== user.id && (
                      <Button size="sm" variant="outline" disabled={message.isPending} onClick={() => message.mutate(p.id)}>
                        <MessageCircle className="h-3.5 w-3.5" /> Message
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {message.isError && <p className="text-sm text-destructive">{message.error.message}</p>}
        </section>

        <p className="flex items-center gap-2 text-sm">
          <Users className="h-4 w-4 text-success" />
          {building?.matches.length ? "Here right now, like you:" : "Nobody here shares your faculty or interests right now (counts appear from 5 people)."}
        </p>
        <p className="-mt-4 flex flex-wrap gap-1.5">
          {building?.matches.map((m) => <MatchChip key={m.key} match={m} />)}
        </p>
      </div>

      <aside className="flex flex-col border-t border-border md:border-t-0 md:border-l">
        <CampusSvg
          label={`Location of ${shape.label}`}
          frame={[bx + bw / 2 - size / 2, by + bh / 2 - size / 2.4, size, size / 1.2]}
          eventCounts={{ [shape.id]: events.length }}
          professors={professors.map((p) => ({ id: p.user.id, name: p.user.fullName, buildingId: shape.id, status: p.status }))}
          badges={false}
          selectedId={shape.id}
          className="h-52 w-full shrink-0"
        />
        <MiniTimeline
          day={day}
          events={events}
          onOpen={(id) => {
            selectBuilding(null);
            openEvent(id);
          }}
        />
      </aside>
    </DialogContent>
  );
}

const PX_PER_HOUR = 22;

/** Vertical timeline of one building's day; overlapping events share the width side by side. */
function MiniTimeline({ day, events, onOpen }: { day: string; events: CampusEvent[]; onOpen: (id: string) => void }) {
  const dayStart = startOfDay(parseISO(day)).getTime();
  const hourOf = (iso: string) => Math.min(24, Math.max(0, (new Date(iso).getTime() - dayStart) / 3600e3));
  const sorted = [...events].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const from = Math.min(8, ...sorted.map((e) => Math.floor(hourOf(e.startTime))));
  const to = Math.max(20, ...sorted.map((e) => Math.ceil(hourOf(e.endTime))));

  // greedy lanes: an event goes into the first lane that is free by its start
  const laneEnds: number[] = [];
  const placed = sorted.map((e) => {
    const start = hourOf(e.startTime);
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane === -1) lane = laneEnds.push(0) - 1;
    laneEnds[lane] = hourOf(e.endTime);
    return { e, lane, start, end: hourOf(e.endTime) };
  });
  const lanes = Math.max(1, laneEnds.length);

  const now = useNow();
  const nowH = isToday(parseISO(day)) ? (now - dayStart) / 3600e3 : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-border bg-white/50">
      <p className="flex items-baseline justify-between px-4 pt-3 pb-2 text-sm">
        <span className="font-medium">{isToday(parseISO(day)) ? "Today" : format(parseISO(day), "EEEE d MMM", { locale: enGB })}</span>
        <span className="text-muted-foreground tabular-nums">
          {events.length} {events.length === 1 ? "event" : "events"}
        </span>
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="relative ml-9" style={{ height: (to - from) * PX_PER_HOUR }}>
          {Array.from({ length: to - from + 1 }, (_, i) => (
            <div key={i} className="absolute right-0 -left-9 flex items-center gap-2" style={{ top: i * PX_PER_HOUR }}>
              <span className="w-7 -translate-y-px text-right text-[10px] text-muted-foreground tabular-nums">{(from + i) % 2 === 0 ? `${from + i}:00` : ""}</span>
              <span className="h-px flex-1 bg-foreground/8" />
            </div>
          ))}
          {placed.map(({ e, lane, start, end }) => (
            <button
              key={e.id}
              onClick={() => onOpen(e.id)}
              className="absolute cursor-pointer overflow-hidden rounded-lg px-2 py-1 text-left ring-1 ring-inset transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              style={{
                top: (start - from) * PX_PER_HOUR + 1,
                height: Math.max((end - start) * PX_PER_HOUR - 2, 20),
                left: `calc(${(lane / lanes) * 100}% + 2px)`,
                width: `calc(${100 / lanes}% - 4px)`,
                // category colour code: tinted fill, solid hairline
                background: `color-mix(in srgb, ${CATEGORY[e.category].color} 14%, white)`,
                ["--tw-ring-color" as string]: `color-mix(in srgb, ${CATEGORY[e.category].color} 55%, transparent)`,
              }}
            >
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: CATEGORY[e.category].color }} aria-hidden />
                <span className="truncate">{e.title}</span>
              </span>
              <span className="block text-[10px] text-muted-foreground tabular-nums">
                {format(new Date(e.startTime), "HH:mm")}–{format(new Date(e.endTime), "HH:mm")}
              </span>
            </button>
          ))}
          {nowH != null && nowH >= from && nowH <= to && (
            <div className="pointer-events-none absolute right-0 -left-1 flex items-center" style={{ top: (nowH - from) * PX_PER_HOUR }} aria-label="Now">
              <span className="h-2 w-2 -translate-y-px rounded-full bg-destructive" />
              <span className="h-px flex-1 bg-destructive" />
            </div>
          )}
          {events.length === 0 && <p className="absolute inset-x-0 top-6 text-center text-sm text-muted-foreground">No events this day.</p>}
        </div>
      </div>
    </div>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
