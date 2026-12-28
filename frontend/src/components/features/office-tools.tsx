"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import { Palette } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError, REPORT_REASON_LABEL, type ReportReason } from "@/lib/api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Input, Label } from "../ui/input";

/* ---------- Direct-message reports (office) ---------- */

type DmReport = {
  id: string;
  reason: ReportReason;
  note: string | null;
  bodySnapshot: string;
  createdAt: string;
  reporter: { fullName: string };
  reported: { id: string; fullName: string };
};

/** Office queue for reported direct messages. Shows the reported text only, never the rest of the chat. */
export function DmReportsQueue() {
  const qc = useQueryClient();
  const reports = useQuery({ queryKey: ["dm-reports"], queryFn: () => api<{ reports: DmReport[] }>("/api/reports").then((d) => d.reports) });
  const close = useMutation({
    mutationFn: (id: string) => api(`/api/reports/${id}`, { method: "PATCH", body: { status: "CLOSED" } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dm-reports"] }),
  });
  const list = reports.data ?? [];
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Reported messages ({list.length})</h3>
      {list.length === 0 && <p className="text-sm text-muted-foreground">No open reports.</p>}
      <ul className="space-y-2">
        {list.map((r) => (
          <li key={r.id} className="space-y-1 rounded-2xl border border-border bg-white/60 p-3">
            <p className="text-xs text-muted-foreground">
              {REPORT_REASON_LABEL[r.reason]} · reported by {r.reporter.fullName} · about {r.reported.fullName} · {format(new Date(r.createdAt), "d MMM, HH:mm", { locale: enGB })}
            </p>
            <p className="rounded-xl bg-white/80 p-2 text-sm break-words whitespace-pre-wrap">“{r.bodySnapshot}”</p>
            {r.note && <p className="text-sm text-muted-foreground">Note: {r.note}</p>}
            <Button size="sm" variant="outline" disabled={close.isPending} onClick={() => close.mutate(r.id)}>
              Mark as handled
            </Button>
          </li>
        ))}
      </ul>
      {close.isError && <p className="text-sm text-destructive">{close.error.message}</p>}
    </section>
  );
}

/* ---------- Tenant theme (office) ---------- */

const THEME_FIELDS: { key: string; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "foreground", label: "Text" },
  { key: "primary", label: "Primary (buttons, selection)" },
  { key: "primaryForeground", label: "Text on primary" },
  { key: "mutedForeground", label: "Muted text" },
  { key: "destructive", label: "Error" },
  { key: "success", label: "Success" },
  { key: "warning", label: "Warning" },
];
type ThemeResponse = { name: string; theme: Record<string, string> };
type Failure = { pair: string; ratio: number; required: number };

/** Colours are checked on the server against WCAG AA before they are saved; failing pairs are listed with their ratio. */
export function ThemeEditor() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [colors, setColors] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<Failure[]>([]);
  const [saved, setSaved] = useState(false);
  const current = useQuery({ queryKey: ["theme"], queryFn: () => api<ThemeResponse>("/api/theme"), enabled: open, staleTime: 0 });

  useEffect(() => {
    if (current.data && open) {
      setName(current.data.name);
      setColors(current.data.theme);
      setFailures([]);
      setSaved(false);
    }
  }, [current.data, open]);

  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => api("/api/theme", { method: "PUT", body: { name: name.trim(), theme: colors } }),
    onSuccess: () => {
      setFailures([]);
      setSaved(true);
      qc.invalidateQueries({ queryKey: ["theme"] });
      // apply right away in this tab (the theme loader only reads on start)
      for (const f of THEME_FIELDS) {
        const variable = { background: "--background", foreground: "--foreground", primary: "--primary", primaryForeground: "--primary-foreground", mutedForeground: "--muted-foreground", destructive: "--destructive", success: "--success", warning: "--warning" }[f.key];
        if (variable && colors[f.key]) document.documentElement.style.setProperty(variable, colors[f.key]);
      }
    },
    onError: (e) => {
      setSaved(false);
      const details = e instanceof ApiError && e.status === 422 ? (e.details as { failures?: Failure[] } | undefined) : undefined;
      setFailures(details?.failures ?? []);
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full">
          <Palette className="h-4 w-4" /> Appearance
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogTitle>Appearance</DialogTitle>
        <DialogDescription>
          Colours for the whole app. A colour set is only saved if all text reaches WCAG AA contrast (4.5:1), and the primary colour reaches 3:1 against the background.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Label>
            University name
            <Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {THEME_FIELDS.map((f) => (
              <Label key={f.key} className="flex-row items-center justify-between gap-2">
                <span className="text-sm">{f.label}</span>
                <input
                  type="color"
                  aria-label={f.label}
                  className="h-9 w-16 cursor-pointer rounded-md border border-border bg-transparent"
                  value={colors[f.key] ?? "#000000"}
                  onChange={(e) => setColors({ ...colors, [f.key]: e.target.value })}
                />
              </Label>
            ))}
          </div>
          {failures.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" role="alert">
              {failures.map((f) => (
                <li key={f.pair}>
                  {f.pair}: {f.ratio}:1, needs {f.required}:1
                </li>
              ))}
            </ul>
          )}
          {save.isError && failures.length === 0 && <p className="text-sm text-destructive">{save.error.message}</p>}
          {saved && <p className="text-sm text-success">Saved. The colours are applied everywhere.</p>}
          <Button type="submit" disabled={save.isPending || current.isPending || !name.trim()}>
            Save appearance
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
