"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, LocateFixed } from "lucide-react";
import { useState } from "react";
import { api, DM_POLICY_LABEL, PROF_STATUS, type DmPolicy, type ProfStatus } from "@/lib/api";
import { BUILDING_LABEL, BUILDING_SHAPES, CAMPUSES, locateBuilding, type CampusId } from "@/lib/campus";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Input, Label, NativeSelect } from "../ui/input";

type Visibility = "ALL" | "PROFESSORS";
export type MyProfStatus = {
  buildingId: string;
  status: ProfStatus;
  visibility: Visibility;
  locationNote: string | null;
  expiresAt: string;
};

const DURATIONS = [30, 60, 120, 240] as const;
const DURATION_LABEL: Record<(typeof DURATIONS)[number], string> = { 30: "30 min", 60: "1 hour", 120: "2 hours", 240: "4 hours" };
const VISIBILITY_LABEL: Record<Visibility, string> = { ALL: "Everyone", PROFESSORS: "Professors only" };
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * Professors publish a status by hand. Nothing is shown by default, nothing is re-sent automatically, and the status
 * ends by itself after the chosen time. "Suggest my building" reads the position once and only ever sends a building id.
 */
export function ProfessorStatusCard({ dmPolicy }: { dmPolicy: DmPolicy }) {
  const qc = useQueryClient();
  const policy = useMutation({
    mutationFn: (value: DmPolicy) => api("/api/users/me/dm-policy", { method: "PATCH", body: { dmPolicy: value } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const mine = useQuery({
    queryKey: ["my-prof-status"],
    queryFn: () => api<{ status: MyProfStatus | null }>("/api/presence/professor/me").then((d) => d.status),
  });

  const [status, setStatus] = useState<ProfStatus>("MESSAGE");
  const [buildingId, setBuildingId] = useState("");
  const [note, setNote] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("ALL");
  const [ttlMinutes, setTtlMinutes] = useState<(typeof DURATIONS)[number]>(60);
  const [hint, setHint] = useState<string | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["my-prof-status"] });
    qc.invalidateQueries({ queryKey: ["buildings"] });
  };
  const publish = useMutation({
    mutationFn: () =>
      api("/api/presence/professor", {
        method: "POST",
        body: { buildingId, status, visibility, ttlMinutes, locationNote: note.trim() || undefined },
      }),
    onSuccess: refresh,
  });
  const hide = useMutation({ mutationFn: () => api("/api/presence", { method: "DELETE" }), onSuccess: refresh });

  const suggest = () => {
    setHint(null);
    if (!navigator.geolocation) return setHint("This browser can't give a location. Pick your building below.");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const id = locateBuilding([pos.coords.longitude, pos.coords.latitude]); // matched on this device
        if (id) {
          setBuildingId(id);
          setHint(`Suggested: ${BUILDING_LABEL[id]}. Check it, then publish.`);
        } else setHint("You're not in a campus building. Pick one yourself.");
      },
      () => setHint("Location was not allowed. Pick your building yourself."),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 },
    );
  };

  const current = mine.data;

  return (
    <section className="mx-5 mt-4 space-y-4 rounded-2xl bg-white/60 p-4 ring-1 ring-border" aria-label="Publish my status">
      <Label>
        Direct messages
        <NativeSelect aria-label="Direct messages" value={dmPolicy} disabled={policy.isPending} onChange={(e) => policy.mutate(e.target.value as DmPolicy)}>
          {(Object.keys(DM_POLICY_LABEL) as DmPolicy[]).map((p) => (
            <option key={p} value={p}>
              {DM_POLICY_LABEL[p]}
            </option>
          ))}
        </NativeSelect>
      </Label>
      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            <span className="font-medium">Visible</span> in {BUILDING_LABEL[current.buildingId]} · {PROF_STATUS[current.status].label} ·{" "}
            {VISIBILITY_LABEL[current.visibility].toLowerCase()} · until {time(current.expiresAt)}
          </p>
          <Button size="sm" variant="outline" disabled={hide.isPending} onClick={() => hide.mutate()}>
            <EyeOff className="h-3.5 w-3.5" /> Hide now
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <EyeOff className="h-4 w-4" /> Hidden. Students don&apos;t see you until you publish a status.
        </p>
      )}

      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Your status">
        {(Object.keys(PROF_STATUS) as ProfStatus[]).map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={status === s}
            onClick={() => setStatus(s)}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl px-2 py-2.5 text-center text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              status === s ? "bg-white shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-white/60",
            )}
          >
            <span className="h-4 w-4 rounded-full border-[3px] bg-[#2B2A28]" style={{ borderColor: PROF_STATUS[s].color }} aria-hidden />
            {PROF_STATUS[s].label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{PROF_STATUS[status].hint}</p>

      <div className="grid gap-3 sm:grid-cols-2">
        <Label className="sm:col-span-2">
          Building
          <div className="flex gap-2">
            <NativeSelect aria-label="Building" value={buildingId} onChange={(e) => setBuildingId(e.target.value)} className="flex-1">
              <option value="">Choose a building …</option>
              {(Object.keys(CAMPUSES) as CampusId[]).map((c) => (
                <optgroup key={c} label={CAMPUSES[c].label}>
                  {BUILDING_SHAPES.filter((b) => b.campus === c).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
            <Button variant="outline" size="sm" onClick={suggest} aria-label="Suggest my building from my location">
              <LocateFixed className="h-3.5 w-3.5" /> Suggest
            </Button>
          </div>
        </Label>
        {hint && <p className="text-xs text-muted-foreground sm:col-span-2">{hint}</p>}

        <Label>
          Short note <span className="font-normal text-muted-foreground">(optional, max. 60 characters)</span>
          <Input value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Office 2.14" />
        </Label>
        <Label>
          Who can see it
          <NativeSelect aria-label="Who can see it" value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
            <option value="ALL">Everyone</option>
            <option value="PROFESSORS">Professors only</option>
          </NativeSelect>
        </Label>
        <Label>
          Visible for
          <NativeSelect aria-label="Visible for" value={ttlMinutes} onChange={(e) => setTtlMinutes(Number(e.target.value) as (typeof DURATIONS)[number])}>
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {DURATION_LABEL[d]}
              </option>
            ))}
          </NativeSelect>
        </Label>
        <div className="flex items-end">
          <Button className="w-full" disabled={!buildingId || publish.isPending} onClick={() => publish.mutate()}>
            <Eye className="h-3.5 w-3.5" /> {current ? "Update status" : "Publish status"}
          </Button>
        </div>
      </div>
      {publish.isError && <p className="text-sm text-destructive">{publish.error.message}</p>}
      <p className="text-xs text-muted-foreground">
        No history is kept and nothing is sent in the background. The status ends by itself after the chosen time.
      </p>
    </section>
  );
}
