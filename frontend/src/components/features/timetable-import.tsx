"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import { CalendarPlus } from "lucide-react";
import { useState } from "react";
import { api, ApiError, type User } from "@/lib/api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";

type Entry = { id: string; title: string; location: string | null; start: string; end: string };
type Report = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: { seen: number; usable: number; outsideWindow: number; skipped: number; created?: number; updated?: number; removed?: number };
};
type ImportResult = { dryRun: boolean; report: Report };

/** Students import their timetable from an .ics file. A check runs first and shows what would change. */
export function TimetableImport({ user }: { user: User }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ics, setIcs] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [check, setCheck] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const entries = useQuery({ queryKey: ["schedule"], queryFn: () => api<{ entries: Entry[] }>("/api/schedule").then((d) => d.entries), enabled: open });

  const run = useMutation({
    mutationFn: (dryRun: boolean) => api<ImportResult>("/api/schedule/import", { method: "POST", body: { ics, dryRun } }),
    onMutate: () => setError(null),
    onSuccess: (res, dryRun) => {
      setCheck(res);
      if (!dryRun) {
        setIcs(null);
        setFileName("");
        setCheck(null);
        qc.invalidateQueries({ queryKey: ["schedule"] });
      }
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 422) setCheck(null);
      setError(e.message);
    },
  });
  const remove = useMutation({
    mutationFn: () => api("/api/schedule", { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["schedule"] }),
  });

  if (user.role !== "STUDENT") return null;
  const upcoming = (entries.data ?? []).filter((e) => new Date(e.end) >= new Date()).slice(0, 5);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setCheck(null);
        setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <CalendarPlus className="h-3.5 w-3.5" /> Timetable
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Import timetable</DialogTitle>
        <DialogDescription>
          Choose the .ics file of your timetable. Only you see it. Importing again updates it. Repeating lessons and cancelled lessons are not imported.
        </DialogDescription>
        <input
          type="file"
          accept=".ics,text/calendar"
          aria-label="Timetable file (.ics)"
          className="text-sm"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setCheck(null);
            setError(null);
            if (!file) return setIcs(null);
            if (file.size > 1_000_000) return setError("The file is too large (max. 1 MB).");
            setFileName(file.name);
            setIcs(await file.text());
          }}
        />
        {ics && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate(true)}>
              Check {fileName}
            </Button>
            {check?.report.ok && (
              <Button size="sm" disabled={run.isPending} onClick={() => run.mutate(false)}>
                Import
              </Button>
            )}
          </div>
        )}
        {check && (
          <div className="space-y-1 rounded-xl bg-white/60 p-3 text-sm" role="status">
            {check.dryRun && check.report.ok && (
              <p>
                {check.report.counts.usable} lessons found: {check.report.counts.created} new, {check.report.counts.updated} updated, {check.report.counts.removed} removed.
              </p>
            )}
            {check.report.errors.map((m) => (
              <p key={m} className="text-destructive">{m}</p>
            ))}
            {check.report.warnings.map((m) => (
              <p key={m} className="text-muted-foreground">{m}</p>
            ))}
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}

        <section className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold">Upcoming imported lessons</h3>
          {upcoming.length === 0 && <p className="text-sm text-muted-foreground">None imported yet.</p>}
          <ul className="space-y-1 text-sm">
            {upcoming.map((e) => (
              <li key={e.id}>
                <span className="tabular-nums">{format(new Date(e.start), "EEE d MMM, HH:mm", { locale: enGB })}</span> · {e.title}
                {e.location && <span className="text-muted-foreground"> · {e.location}</span>}
              </li>
            ))}
          </ul>
          {(entries.data?.length ?? 0) > 0 && (
            <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Remove all imported lessons
            </Button>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
