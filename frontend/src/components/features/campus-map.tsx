"use client";

import { format, isToday, parseISO } from "date-fns";
import { enGB } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { useEffect } from "react";
import type { User } from "@/lib/api";
import { CAMPUSES, SHAPE_BY_ID, SIM_LOCATIONS, type CampusId } from "@/lib/campus";
import { overlapsDay, useBuildings, useCurrentBuilding, useEvents } from "@/lib/queries";
import { useCampusStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { EventFormDialog } from "./calendar-section";
import { CampusSvg } from "./campus-svg";
import { Card } from "../ui/card";

export function CampusMap({ user }: { user: User }) {
  const { campus, setCampus, day, selectedBuildingId, selectBuilding, simLocation, hoveredBuildingId } = useCampusStore();
  const events = useEvents();
  const buildings = useBuildings();

  const dayEvents = (events.data ?? []).filter((e) => e.status !== "REJECTED" && overlapsDay(e, day));
  const counts: Record<string, number> = {};
  for (const e of dayEvents) counts[e.buildingId] = (counts[e.buildingId] ?? 0) + 1;
  const onCampus = dayEvents.filter((e) => SHAPE_BY_ID[e.buildingId]?.campus === campus).length;

  const matches = Object.fromEntries((buildings.data ?? []).map((b) => [b.id, b.matches]));

  // hovering an event on the other campus: glide over after a short dwell, so sweeping the list doesn't flip-flop
  const hoverCampus = hoveredBuildingId ? SHAPE_BY_ID[hoveredBuildingId]?.campus : undefined;
  useEffect(() => {
    if (!hoverCampus || hoverCampus === campus) return;
    const t = setTimeout(() => setCampus(hoverCampus), 350);
    return () => clearTimeout(t);
  }, [hoverCampus, campus, setCampus]);
  const sim = SIM_LOCATIONS[simLocation];
  const marker = useCurrentBuilding(user.role) && sim.campus === campus ? sim : null;
  const professors = (buildings.data ?? []).flatMap((b) =>
    b.professors.map((p) => ({ id: p.user.id, name: p.user.fullName, buildingId: b.id, status: p.status })),
  );

  return (
    <Card className="relative h-full overflow-hidden">
      <CampusSvg
        label={`Map of ${CAMPUSES[campus].label}, ${CAMPUSES[campus].street}`}
        eventCounts={counts}
        matches={matches}
        focusId={hoveredBuildingId}
        professors={professors}
        selectedId={selectedBuildingId}
        onSelect={selectBuilding}
        marker={marker}
        frame={CAMPUSES[campus].frame}
        className="absolute inset-0 h-full w-full"
      />

      <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2 pr-16">
        <div className="glass-pill flex rounded-full p-1" role="group" aria-label="Choose campus">
          {(Object.keys(CAMPUSES) as CampusId[]).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={campus === id}
              onClick={() => setCampus(id)}
              className={cn(
                "h-9 cursor-pointer rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                campus === id ? "bg-foreground text-white shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {CAMPUSES[id].label}
            </button>
          ))}
        </div>
        <p className="glass-pill flex h-11 items-center gap-2 rounded-full px-4 text-sm" aria-live="polite">
          <CalendarDays className="h-4 w-4 text-primary" />
          <span className="font-medium">{isToday(parseISO(day)) ? "Today" : format(parseISO(day), "EEE d MMM", { locale: enGB })}</span>
          <span className="text-muted-foreground tabular-nums">
            · {onCampus} {onCampus === 1 ? "event" : "events"}
          </span>
        </p>
      </div>

      {user.role !== "STUDENT" && (
        <div className="absolute top-4 right-4">
          <EventFormDialog user={user} />
        </div>
      )}

      {events.isError && (
        <p className="glass-pill absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-sm text-destructive">Events could not be loaded.</p>
      )}
    </Card>
  );
}
