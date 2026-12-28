"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, isPast } from "date-fns";
import { enGB } from "date-fns/locale";
import { CalendarDays, Check, Clock, MapPin, Users } from "lucide-react";
import { api, EVENT_REPORT_REASON_LABEL, REJECT_REASON_LABEL, ROLE_LABEL, type CampusEvent, type EventReportReason, type MyChat, type PublicUser, type User } from "@/lib/api";
import { CAMPUSES, SHAPE_BY_ID } from "@/lib/campus";
import { useBuildings, useEvents } from "@/lib/queries";
import { useCampusStore } from "@/lib/store";
import { cn, useLastDefined } from "@/lib/utils";
import { CategoryTag } from "./calendar-section";
import { CampusSvg, initials } from "./campus-svg";
import { Badge } from "../ui/badge";
import { useState } from "react";
import { Button } from "../ui/button";
import { Input, NativeSelect } from "../ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

const HUES = [222, 262, 172, 18, 330, 140, 40, 196];
const hue = (id: string) => HUES[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

function Avatar({ person, className }: { person: PublicUser; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2 ring-white", className)}
      style={{ background: `hsl(${hue(person.id)} 55% 48%)` }}
    >
      {initials(person.fullName)}
    </span>
  );
}

/** Opened from the calendar or the map; reads the event from the shared events cache. */
export function EventDialog({ user }: { user: User }) {
  const { openEventId, openEvent } = useCampusStore();
  const current = useEvents().data?.find((e) => e.id === openEventId);
  const event = useLastDefined(current);
  return (
    <Dialog open={!!current} onOpenChange={(o) => !o && openEvent(null)}>
      {event && <EventSheet event={event} user={user} />}
    </Dialog>
  );
}

function EventSheet({ event: e, user }: { event: CampusEvent; user: User }) {
  const qc = useQueryClient();
  const building = useBuildings().data?.find((b) => b.id === e.buildingId);
  const shape = SHAPE_BY_ID[e.buildingId];
  const going = e.attendees.some((a) => a.user.id === user.id);
  const over = isPast(new Date(e.endTime));
  // you first, then everyone else in sign-up order
  const people = [...e.attendees.filter((a) => a.user.id === user.id), ...e.attendees.filter((a) => a.user.id !== user.id)].map((a) => a.user);

  const attend = useMutation({
    mutationFn: () => api(`/api/events/${e.id}/attend`, { method: going ? "DELETE" : "POST" }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["events"] }), qc.invalidateQueries({ queryKey: ["recommendations"] })]),
  });
  const chats = useQuery({ queryKey: ["chats"], queryFn: () => api<{ mine: MyChat[] }>("/api/chats") });
  const inGroup = !!e.group && !!chats.data?.mine.some((c) => c.id === e.group!.id);
  const join = useMutation({
    mutationFn: (id: string) => api(`/api/chats/${id}/join`, { method: "POST" }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["chats"] }), qc.invalidateQueries({ queryKey: ["recommendations"] })]),
  });

  const [bx, by, bw, bh] = shape.box;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  return (
    <DialogContent className="max-w-3xl gap-0 p-0 md:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-6 p-6 md:p-7">
        <div className="space-y-2 pr-8 md:pr-0">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <CategoryTag category={e.category} className="text-sm" />
            <span>
              {e.createdBy.fullName} · {ROLE_LABEL[e.createdBy.role]}
            </span>
          </p>
          <DialogTitle className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance">{e.title}</DialogTitle>
          {e.status === "PENDING" && <Badge variant="warning">Awaiting approval by the university office</Badge>}
          {e.status === "REJECTED" && <Badge variant="destructive">Rejected</Badge>}
          {e.status === "REJECTED" && e.rejectionReason && (
            <p className="text-sm text-muted-foreground">
              Reason: {REJECT_REASON_LABEL[e.rejectionReason]}
              {e.rejectionNote && <> — “{e.rejectionNote}”</>}
            </p>
          )}
        </div>

        <dl className="grid gap-2.5 text-sm">
          <div className="flex items-center gap-3">
            <dt className="sr-only">Date</dt>
            <CalendarDays className="h-4 w-4 text-muted-foreground" />
            <dd>{format(new Date(e.startTime), "EEEE d MMMM yyyy", { locale: enGB })}</dd>
          </div>
          <div className="flex items-center gap-3">
            <dt className="sr-only">Time</dt>
            <Clock className="h-4 w-4 text-muted-foreground" />
            <dd className="tabular-nums">
              {format(new Date(e.startTime), "HH:mm")} – {format(new Date(e.endTime), "HH:mm")}
            </dd>
          </div>
          <div className="flex items-center gap-3">
            <dt className="sr-only">Place</dt>
            <MapPin className="h-4 w-4 text-muted-foreground" />
            <dd>
              {shape.label} · {CAMPUSES[shape.campus].label}
            </dd>
          </div>
          {e.group && (
            <div className="flex items-center gap-3">
              <dt className="sr-only">Group</dt>
              <Users className="h-4 w-4 text-muted-foreground" />
              <dd className="flex flex-wrap items-center gap-2">
                {e.group.name}
                {inGroup ? (
                  <span className="text-xs font-medium text-success">You're in this group</span>
                ) : (
                  <Button size="sm" variant="secondary" className="h-7" disabled={join.isPending} onClick={() => join.mutate(e.group!.id)}>
                    Join group
                  </Button>
                )}
              </dd>
            </div>
          )}
        </dl>

        <DialogDescription className="text-[15px] leading-relaxed text-foreground/85">{e.description ?? "No description."}</DialogDescription>

        <div className="flex flex-wrap items-center gap-3">
          {e.status !== "APPROVED" ? (
            <p className="text-sm text-muted-foreground">Sign-up opens once the event is approved.</p>
          ) : over ? (
            <p className="text-sm text-muted-foreground">This event is already over.</p>
          ) : going ? (
            <>
              <span className="flex h-10 items-center gap-2 rounded-full bg-success/12 px-4 text-sm font-medium text-success">
                <Check className="h-4 w-4" /> You're going
              </span>
              <Button variant="ghost" disabled={attend.isPending} onClick={() => attend.mutate()}>
                Cancel
              </Button>
            </>
          ) : (
            <Button disabled={attend.isPending} onClick={() => attend.mutate()} className="px-6">
              Sign up
            </Button>
          )}
          {attend.isError && <span className="text-sm text-destructive">{attend.error.message}</span>}
        </div>

        {e.status === "APPROVED" && e.createdBy.id !== user.id && <ReportEvent eventId={e.id} />}

        <section className="space-y-3">
          <h3 className="flex items-baseline gap-2 font-semibold">
            Who's going
            <span className="text-sm font-normal text-muted-foreground tabular-nums">{people.length}</span>
          </h3>
          {people.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody has signed up yet{e.status === "APPROVED" && !over ? " – be the first." : "."}</p>
          ) : (
            <ul className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
              {people.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-full bg-white/70 py-1 pr-3 pl-1 text-sm ring-1 ring-border">
                  <Avatar person={p} className="h-6 w-6 text-[9px] ring-0" />
                  {p.id === user.id ? "You" : p.fullName}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="relative flex flex-col border-t border-border md:border-t-0 md:border-l">
        <CampusSvg
          label={`Location of ${shape.label}, ${CAMPUSES[shape.campus].label}`}
          eventCounts={{ [shape.id]: 1 }}
          badges={false}
          selectedId={shape.id}
          frame={[cx - 110, cy - 120, 220, 240]}
          className="h-56 w-full md:h-auto md:flex-1"
        />
        <div className="border-t border-border bg-white/60 px-5 py-4">
          <p className="font-medium">{shape.label}</p>
          <p className="text-sm text-muted-foreground">{building?.description ?? CAMPUSES[shape.campus].label}</p>
        </div>
      </aside>
    </DialogContent>
  );
}

/** Any signed-in user can flag an approved event. The office decides; one report per person. */
function ReportEvent({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<EventReportReason>("MISLEADING");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const report = useMutation({
    mutationFn: () => api(`/api/events/${eventId}/reports`, { method: "POST", body: { reason, note: note.trim() || undefined } }),
    onSuccess: () => setSent(true),
  });
  if (sent) return <p className="text-sm text-muted-foreground">Thanks. The office will review this event.</p>;
  if (!open)
    return (
      <button type="button" className="w-fit cursor-pointer text-sm text-muted-foreground underline" onClick={() => setOpen(true)}>
        Report this event
      </button>
    );
  return (
    <form
      className="grid gap-2 rounded-2xl border border-border bg-white/60 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        report.mutate();
      }}
    >
      <NativeSelect aria-label="Report reason" value={reason} onChange={(e) => setReason(e.target.value as EventReportReason)}>
        {(Object.keys(EVENT_REPORT_REASON_LABEL) as EventReportReason[]).map((r) => (
          <option key={r} value={r}>
            {EVENT_REPORT_REASON_LABEL[r]}
          </option>
        ))}
      </NativeSelect>
      <Input aria-label="Report note" maxLength={500} placeholder={reason === "OTHER" ? "What is wrong? (required)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="submit" variant="outline" disabled={report.isPending || (reason === "OTHER" && !note.trim())}>
        Send report
      </Button>
      {report.isError && <p className="text-sm text-destructive sm:col-span-3">{report.error.message}</p>}
    </form>
  );
}
