"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import { Flag, UserX } from "lucide-react";
import { useState } from "react";
import { api, EVENT_REPORT_REASON_LABEL, type EventReportReason } from "@/lib/api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";

/** Blocked people: list and unblock. Blocking itself happens in the chat header. */
export function BlocksDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: () => api<{ blocks: { id: string; fullName: string }[] }>("/api/blocks").then((d) => d.blocks), enabled: open });
  const unblock = useMutation({
    mutationFn: (id: string) => api(`/api/blocks/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["blocks"] }),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <UserX className="h-3.5 w-3.5" /> Blocked
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Blocked people</DialogTitle>
        <DialogDescription>Blocked people can't message you, and you can't message them. They are also hidden from search and suggestions.</DialogDescription>
        {blocks.data?.length === 0 && <p className="text-sm text-muted-foreground">Nobody is blocked.</p>}
        <ul className="space-y-2">
          {blocks.data?.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2 text-sm">
              {b.fullName}
              <Button size="sm" variant="outline" disabled={unblock.isPending} onClick={() => unblock.mutate(b.id)}>
                Unblock
              </Button>
            </li>
          ))}
        </ul>
        {unblock.isError && <p className="text-sm text-destructive">{unblock.error.message}</p>}
      </DialogContent>
    </Dialog>
  );
}

const OUTCOME: Record<string, string> = { DISMISSED: "Reviewed, no action", REMOVED: "Event removed" };

/** Your own event reports and what the office decided. You never see who decided. */
export function MyEventReportsDialog() {
  const [open, setOpen] = useState(false);
  const reports = useQuery({
    queryKey: ["my-event-reports"],
    queryFn: () =>
      api<{ reports: { id: string; status: string; outcome: string | null; reason: EventReportReason; createdAt: string; event: { title: string } }[] }>("/api/event-reports/mine").then((d) => d.reports),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Flag className="h-3.5 w-3.5" /> My reports
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>My event reports</DialogTitle>
        <DialogDescription>The status of the events you reported.</DialogDescription>
        {reports.data?.length === 0 && <p className="text-sm text-muted-foreground">You haven't reported any events.</p>}
        <ul className="space-y-2 text-sm">
          {reports.data?.map((r) => (
            <li key={r.id} className="rounded-xl bg-white/60 p-3">
              <p className="font-medium">{r.event.title}</p>
              <p className="text-xs text-muted-foreground">
                {EVENT_REPORT_REASON_LABEL[r.reason]} · {format(new Date(r.createdAt), "d MMM yyyy", { locale: enGB })}
              </p>
              <p>{r.status === "OPEN" ? "Under review" : (r.outcome && OUTCOME[r.outcome]) ?? "Closed"}</p>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
