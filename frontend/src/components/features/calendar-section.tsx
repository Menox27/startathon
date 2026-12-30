"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, getISODay, isPast, isToday, parseISO, startOfWeek } from "date-fns";
import { enGB } from "date-fns/locale";
import { Check, ChevronLeft, ChevronRight, MapPin, Plus, ShieldCheck, SlidersHorizontal, Users, X } from "lucide-react";
import { useState } from "react";
import {
  api,
  CATEGORY,
  EVENT_REPORT_REASON_LABEL,
  type EventReportItem,
  FACULTY_LABEL,
  INTEREST_LABEL,
  INTERESTS,
  MATCH_PALETTE,
  REJECT_REASON_LABEL,
  type RejectReason,
  type CampusEvent,
  type EventCategory,
  type Interest,
  type Recommendation,
  type User,
} from "@/lib/api";
import { BUILDING_LABEL, BUILDING_SHAPES, CAMPUSES, SHAPE_BY_ID, type CampusId } from "@/lib/campus";
import { overlapsDay, useCourses, useEvents, useRecommendations } from "@/lib/queries";
import { useCampusStore, useMatchColor } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { TimetableImport } from "./timetable-import";
import { ThemeEditor } from "./office-tools";
import { MyEventReportsDialog } from "./my-tools";
import { DmReportsQueue } from "./office-tools";
import { Card } from "../ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Input, Label, NativeSelect, Textarea } from "../ui/input";

const key = (d: Date) => format(d, "yyyy-MM-dd");
const hm = (iso: string) => format(new Date(iso), "HH:mm");

/** Coloured dot + label for an event category. */
export function CategoryTag({ category, className }: { category: EventCategory; className?: string }) {
  const c = CATEGORY[category];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", className)} style={{ color: c.text }}>
      <span className="h-2 w-2 rounded-full" style={{ background: c.color }} aria-hidden />
      {c.label}
    </span>
  );
}

/** Left tile: the user's own schedule (top half) and event recommendations (bottom half). */
export function CalendarPanel({ user }: { user: User }) {
  return (
    <Card className="flex h-full min-h-0 flex-col">
      <div className="flex justify-end px-4 pt-3">
        <MyEventReportsDialog />
        <TimetableImport user={user} />
      </div>
      <Schedule user={user} />
      <Recommendations user={user} />
    </Card>
  );
}

type Slot = { id: string; start: string; end: string; title: string; where: string; buildingId: string; color: string; event?: CampusEvent };

/** Hovering or focusing an entry lights its building on the map and dims the rest. */
function useHoverBuilding(buildingId: string) {
  const hover = useCampusStore((s) => s.hoverBuilding);
  const off = () => hover(null);
  return { onMouseEnter: () => hover(buildingId), onMouseLeave: off, onFocus: () => hover(buildingId), onBlur: off };
}

function Schedule({ user }: { user: User }) {
  const { day, setDay, openEvent } = useCampusStore();
  const courses = useCourses();
  const events = useEvents();
  const date = parseISO(day);
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date, { weekStartsOn: 1 }), i));

  // students and professors: their courses; organisers: the events they created
  const slotsOn = (k: string): Slot[] => {
    const weekday = getISODay(parseISO(k));
    const lectures = (courses.data ?? [])
      .filter((c) => c.weekday === weekday)
      .map((c) => ({ id: c.id, start: c.start, end: c.end, title: c.title, where: `${c.room} · ${BUILDING_LABEL[c.buildingId]}`, buildingId: c.buildingId, color: CATEGORY.STUDY.color }));
    const mine = (events.data ?? [])
      .filter((e) => e.createdBy.id === user.id && overlapsDay(e, k))
      .map((e) => ({ id: e.id, start: hm(e.startTime), end: hm(e.endTime), title: e.title, where: BUILDING_LABEL[e.buildingId], buildingId: e.buildingId, color: CATEGORY[e.category].color, event: e }));
    return [...lectures, ...mine].sort((a, b) => a.start.localeCompare(b.start));
  };
  const list = slotsOn(day);
  const isLearner = user.role === "STUDENT" || user.role === "PROFESSOR";

  return (
    <section aria-label="My schedule" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-5 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{format(date, "LLLL yyyy", { locale: enGB })}</h2>
        <div className="flex items-center gap-1">
          {!isToday(date) && (
            <Button variant="ghost" size="sm" onClick={() => setDay(key(new Date()))}>
              Today
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setDay(key(addDays(date, -7)))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => setDay(key(addDays(date, 7)))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-7 gap-1 px-3" role="group" aria-label="Pick a day">
        {week.map((d) => {
          const k = key(d);
          const active = k === day;
          const n = slotsOn(k).length;
          return (
            <button
              key={k}
              onClick={() => setDay(k)}
              aria-pressed={active}
              aria-label={`${format(d, "EEEE d MMMM", { locale: enGB })}, ${n} entries`}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-0.5 rounded-2xl py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active ? "bg-foreground text-white shadow-md" : "hover:bg-white/70",
              )}
            >
              <span className={cn("text-[11px] font-medium", active ? "text-white/70" : "text-muted-foreground")}>{format(d, "EEEEEE", { locale: enGB })}</span>
              <span className={cn("text-[15px] font-semibold tabular-nums", !active && isToday(d) && "text-primary")}>{format(d, "d")}</span>
              <span className="flex h-1.5 gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(n, 3) }, (_, i) => (
                  <span key={i} className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-white/80" : "bg-[#2B63D9]/70")} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <p className="flex items-baseline justify-between gap-2 px-5 pt-3 pb-1 text-sm">
        <span className="font-medium">{isToday(date) ? "Today" : format(date, "EEEE d MMMM", { locale: enGB })}</span>
        <span className="truncate text-muted-foreground">{isLearner ? (user.faculty ? FACULTY_LABEL[user.faculty] : "") : "Your events"}</span>
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {courses.isPending || events.isPending ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">Loading …</p>
        ) : list.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{isLearner ? "No classes this day." : "None of your events this day."}</p>
        ) : (
          <ul>
            {list.map((s) => (
              <li key={s.id}>
                <SlotRow slot={s} onOpen={s.event && (() => openEvent(s.event!.id))} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {user.role === "OFFICE" && (
        <div className="px-3 pb-2">
          <ModerationDialog events={events.data ?? []} />
          <div className="mt-2">
            <ThemeEditor />
          </div>
        </div>
      )}
    </section>
  );
}

function SlotRow({ slot: s, onOpen }: { slot: Slot; onOpen?: () => void }) {
  const hover = useHoverBuilding(s.buildingId);
  const Row = onOpen ? "button" : "div";
  return (
    <Row
      {...hover}
      {...(onOpen && { onClick: onOpen })}
      tabIndex={onOpen ? undefined : 0}
      className={cn(
        "grid w-full grid-cols-[3rem_minmax(0,1fr)] items-start gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-white/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        onOpen && "cursor-pointer",
      )}
    >
      <span className="text-sm leading-tight font-semibold tabular-nums">
        {s.start}
        <span className="block text-[11px] font-normal text-muted-foreground">{s.end}</span>
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
          <span className="truncate text-sm font-medium">{s.title}</span>
          {s.event?.status === "PENDING" && <Badge variant="warning">Awaiting approval</Badge>}
          {s.event?.status === "REJECTED" && <Badge variant="destructive">Rejected</Badge>}
        </span>
        <span className="block truncate pl-4 text-xs text-muted-foreground">{s.where}</span>
      </span>
    </Row>
  );
}

function Recommendations({ user }: { user: User }) {
  const recs = useRecommendations();
  const { openEvent } = useCampusStore();
  return (
    <section aria-label="Recommended for you" className="flex min-h-0 flex-1 flex-col border-t border-border">
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-1">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Recommended for you</h2>
        {user.role === "STUDENT" && <InterestsDialog user={user} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {recs.isPending ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">Loading …</p>
        ) : recs.isError ? (
          <p className="px-2 py-3 text-sm text-destructive">Recommendations could not be loaded.</p>
        ) : recs.data.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {user.role === "STUDENT" ? "Pick a few interests and we'll suggest events for you." : "Nothing to recommend right now."}
          </p>
        ) : (
          <ul className="space-y-1">
            {recs.data.map((r) => (
              <li key={r.event.id}>
                <RecommendationRow rec={r} userId={user.id} onOpen={() => openEvent(r.event.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function why({ reasons }: Recommendation) {
  const parts = [];
  if (reasons.group) parts.push("Your group");
  if (reasons.faculty) parts.push("Your faculty");
  if (reasons.interests.length) parts.push(`You like ${reasons.interests.map((i) => INTEREST_LABEL[i]).join(", ")}`);
  return parts.join(" · ");
}

function RecommendationRow({ rec, userId, onOpen }: { rec: Recommendation; userId: string; onOpen: () => void }) {
  const qc = useQueryClient();
  const e = rec.event;
  const hover = useHoverBuilding(e.buildingId);
  const refresh = () => Promise.all(["chats", "recommendations", "events"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const join = useMutation({ mutationFn: (id: string) => api(`/api/chats/${id}/join`, { method: "POST" }), onSuccess: refresh });
  const attend = useMutation({ mutationFn: () => api(`/api/events/${e.id}/attend`, { method: "POST" }), onSuccess: refresh });
  const going = e.attendees.some((a) => a.user.id === userId);
  const start = new Date(e.startTime);
  return (
    <div {...hover} className="rounded-2xl px-3 py-2.5 transition-colors hover:bg-white/80">
      <button onClick={onOpen} className="block w-full cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <span className="flex items-center justify-between gap-2">
          <CategoryTag category={e.category} />
          <span className="text-xs text-muted-foreground tabular-nums">
            {isToday(start) ? "Today" : format(start, "EEE d MMM", { locale: enGB })}, {hm(e.startTime)}
          </span>
        </span>
        <span className="mt-0.5 block truncate font-medium">{e.title}</span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">{BUILDING_LABEL[e.buildingId]}</span>
        </span>
        <span className="mt-0.5 block text-xs font-medium text-foreground/70">{why(rec)}</span>
      </button>
      <div className="mt-2 flex items-center justify-between gap-2">
        {e.group ? (
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{e.group.name}</span>
            {rec.reasons.group ? (
              <span className="shrink-0">· member</span>
            ) : (
              <button
                disabled={join.isPending}
                onClick={() => join.mutate(e.group!.id)}
                className="shrink-0 cursor-pointer font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                · join group
              </button>
            )}
          </span>
        ) : (
          <span />
        )}
        {going ? (
          // green only for the event itself, never for group membership
          <span className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-success/12 px-2.5 text-xs font-medium text-success">
            <Check className="h-3.5 w-3.5" /> Going
          </span>
        ) : (
          <Button size="sm" className="h-7 shrink-0" disabled={attend.isPending} onClick={() => attend.mutate()}>
            Sign up
          </Button>
        )}
      </div>
    </div>
  );
}

function InterestsDialog({ user }: { user: User }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Interest[]>(user.interests);
  const save = useMutation({
    mutationFn: () => api<{ user: User }>("/api/users/me/interests", { method: "PATCH", body: { interests: picked } }),
    onSuccess: ({ user: u }) => {
      qc.setQueryData(["me"], u);
      return qc.invalidateQueries({ queryKey: ["recommendations"] });
    },
  });
  const toggle = (i: Interest) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  return (
    <Dialog
      onOpenChange={(o) => {
        if (!o) return;
        setPicked(user.interests);
        save.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Interests
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Your interests</DialogTitle>
        <DialogDescription>
          We combine them with your faculty{user.faculty ? ` (${FACULTY_LABEL[user.faculty]})` : ""} and the groups you joined to suggest events.
        </DialogDescription>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Interests">
          {INTERESTS.map((i) => (
            <button
              key={i}
              type="button"
              aria-pressed={picked.includes(i)}
              onClick={() => toggle(i)}
              className={cn(
                "cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                picked.includes(i) ? "bg-foreground text-white ring-foreground" : "bg-white/70 ring-border hover:bg-white",
              )}
            >
              {INTEREST_LABEL[i]}
            </button>
          ))}
        </div>
        <MapColours faculty={user.faculty ? FACULTY_LABEL[user.faculty] : null} interests={picked} />
        <div className="flex items-center gap-3">
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
          {save.isSuccess && <span className="text-sm text-success">Saved – recommendations updated.</span>}
          {save.isError && <span className="text-sm text-destructive">{save.error.message}</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Pick the bubble colour for your faculty and each chosen hobby. Applies instantly, saved on this device. */
function MapColours({ faculty, interests }: { faculty: string | null; interests: Interest[] }) {
  const colorOf = useMatchColor();
  const setColor = useCampusStore((s) => s.setMatchColor);
  const rows = [
    ...(faculty ? [{ key: "FACULTY", label: "My faculty", title: faculty, current: colorOf({ kind: "FACULTY", key: "FACULTY" }) }] : []),
    ...interests.map((i) => ({ key: i, label: INTEREST_LABEL[i], title: INTEREST_LABEL[i], current: colorOf({ kind: "INTEREST", key: i }) })),
  ];
  if (rows.length === 0) return null;
  return (
    <fieldset className="space-y-2 border-t border-border pt-4">
      <legend className="sr-only">Map colours</legend>
      <p className="text-sm font-medium">Map colours</p>
      <p className="-mt-1 text-xs text-muted-foreground">The bubbles under each building use these colours.</p>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 text-sm" title={r.title}>
              <span className="h-3 w-3 rounded-full" style={{ background: r.current }} aria-hidden />
              <span className="truncate">{r.label}</span>
            </span>
            <span className="flex shrink-0 gap-1" role="radiogroup" aria-label={`Colour for ${r.label}`}>
              {MATCH_PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={r.current === c}
                  aria-label={c}
                  onClick={() => setColor(r.key, c)}
                  className={cn(
                    "h-5 w-5 cursor-pointer rounded-full ring-offset-2 transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    r.current === c && "ring-2 ring-foreground/60",
                  )}
                  style={{ background: c }}
                />
              ))}
            </span>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** The "+" on the map (not for students). Prefills the selected day and building. */
export function EventFormDialog({ user }: { user: User }) {
  const qc = useQueryClient();
  const { day, setDay, selectedBuildingId, setCampus, openEvent } = useCampusStore();
  const fresh = () => ({
    title: "",
    description: "",
    buildingId: selectedBuildingId ?? "",
    date: day,
    start: "14:00",
    end: "16:00",
    category: (user.role === "CLUB" || user.role === "COUNCIL" ? "CLUB" : user.role === "PROFESSOR" ? "STUDY" : "TRAINING") as EventCategory,
    tags: [] as Interest[],
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(fresh);
  const set = (k: "title" | "description" | "buildingId" | "date" | "start" | "end" | "category") => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  const create = useMutation({
    mutationFn: () =>
      api<{ event: CampusEvent }>("/api/events", {
        method: "POST",
        body: {
          title: form.title,
          description: form.description || undefined,
          buildingId: form.buildingId,
          category: form.category,
          tags: form.tags,
          startTime: new Date(`${form.date}T${form.start}`).toISOString(),
          endTime: new Date(`${form.date}T${form.end}`).toISOString(),
        },
      }),
    onSuccess: async ({ event }) => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["events"] }), qc.invalidateQueries({ queryKey: ["recommendations"] })]);
      setOpen(false);
      // jump to the new event so its status (pending / published) is visible right away
      setCampus(SHAPE_BY_ID[event.buildingId].campus);
      setDay(form.date);
      openEvent(event.id);
    },
  });
  const invalidTime = form.end <= form.start;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setForm(fresh());
          create.reset();
        }
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        <button
          aria-label="Create event"
          className="glass-pill flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Plus className="h-4.5 w-4.5" />
          <span className="hidden sm:inline">Event</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogTitle>Create event</DialogTitle>
        <DialogDescription>
          {user.role === "CLUB"
            ? "Club events go live once the university office approves them."
            : "Your event shows up in the calendar and on the map right away."}
        </DialogDescription>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Label className="sm:col-span-2">
            Title
            <Input required maxLength={120} value={form.title} onChange={set("title")} placeholder="e.g. Maths 2 study group" />
          </Label>
          <Label>
            Building
            <NativeSelect required value={form.buildingId} onChange={set("buildingId")}>
              <option value="" disabled>
                Choose a building …
              </option>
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
          </Label>
          <Label>
            Category
            <NativeSelect value={form.category} onChange={set("category")}>
              {(Object.keys(CATEGORY) as EventCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY[c].label}
                </option>
              ))}
            </NativeSelect>
          </Label>
          <Label>
            Date
            <Input type="date" required value={form.date} onChange={set("date")} />
          </Label>
          <div className="grid grid-cols-2 gap-3">
            <Label>
              Start
              <Input type="time" required value={form.start} onChange={set("start")} />
            </Label>
            <Label>
              End
              <Input type="time" required value={form.end} onChange={set("end")} aria-invalid={invalidTime} />
            </Label>
          </div>
          <fieldset className="space-y-1.5 sm:col-span-2">
            <legend className="text-sm font-medium">Who might like it?</legend>
            <div className="flex flex-wrap gap-1.5">
              {INTERESTS.map((i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={form.tags.includes(i)}
                  onClick={() => setForm({ ...form, tags: form.tags.includes(i) ? form.tags.filter((t) => t !== i) : [...form.tags, i] })}
                  className={cn(
                    "cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium ring-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    form.tags.includes(i) ? "bg-foreground text-white ring-foreground" : "bg-white/70 ring-border hover:bg-white",
                  )}
                >
                  {INTEREST_LABEL[i]}
                </button>
              ))}
            </div>
          </fieldset>
          <Label className="sm:col-span-2">
            Description (optional)
            <Textarea maxLength={1000} value={form.description} onChange={set("description")} />
          </Label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={create.isPending || invalidTime}>
              {user.role === "CLUB" ? "Submit for approval" : "Publish"}
            </Button>
            {invalidTime && <span className="text-sm text-destructive">The end must be after the start.</span>}
            {create.isError && <span className="text-sm text-destructive">{create.error.message}</span>}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Reason and optional note for a rejection, shared by the approval queue and the report queue. */
function ReasonFields({ reason, note, onReason, onNote }: { reason: RejectReason; note: string; onReason: (r: RejectReason) => void; onNote: (n: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)]">
      <NativeSelect aria-label="Rejection reason" value={reason} onChange={(e) => onReason(e.target.value as RejectReason)}>
        {(Object.keys(REJECT_REASON_LABEL) as RejectReason[]).map((r) => (
          <option key={r} value={r}>
            {REJECT_REASON_LABEL[r]}
          </option>
        ))}
      </NativeSelect>
      <Input aria-label="Explanation" maxLength={500} placeholder={reason === "OTHER" ? "Explanation (required)" : "Explanation (optional)"} value={note} onChange={(e) => onNote(e.target.value)} />
    </div>
  );
}

/** Visible only to OFFICE (the API enforces it as well): club events wait here for approval; reports are handled below. */
function ModerationDialog({ events }: { events: CampusEvent[] }) {
  const qc = useQueryClient();
  const pending = events.filter((e) => e.status === "PENDING" && !isPast(new Date(e.endTime)));
  const reports = useQuery({ queryKey: ["event-reports"], queryFn: () => api<{ reports: EventReportItem[] }>("/api/event-reports").then((d) => d.reports) });
  const [reasons, setReasons] = useState<Record<string, { reason: RejectReason; note: string }>>({});
  const draft = (id: string) => reasons[id] ?? { reason: "OTHER" as RejectReason, note: "" };
  const setDraft = (id: string, v: Partial<{ reason: RejectReason; note: string }>) => setReasons((r) => ({ ...r, [id]: { ...draft(id), ...v } }));
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ["events"] }), qc.invalidateQueries({ queryKey: ["recommendations"] }), qc.invalidateQueries({ queryKey: ["event-reports"] })]);
  const moderate = useMutation({
    mutationFn: (v: { id: string; status: "APPROVED" } | { id: string; status: "REJECTED"; reason: RejectReason; note: string }) =>
      api(`/api/events/${v.id}/status`, { method: "PATCH", body: v.status === "APPROVED" ? { status: "APPROVED" } : { status: "REJECTED", reason: v.reason, note: v.note || undefined } }),
    onSuccess: refresh,
  });
  const decideReport = useMutation({
    mutationFn: (v: { id: string; action: "DISMISS" } | { id: string; action: "REMOVE"; reason: RejectReason; note: string }) =>
      api(`/api/event-reports/${v.id}`, { method: "PATCH", body: v.action === "DISMISS" ? { action: "DISMISS" } : { action: "REMOVE", reason: v.reason, note: v.note || undefined } }),
    onSuccess: refresh,
  });
  const openReports = reports.data ?? [];

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full">
          <ShieldCheck className="h-4 w-4" /> Moderation
          {pending.length > 0 && <Badge variant="warning">{pending.length} open</Badge>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogTitle>Moderation</DialogTitle>
        <DialogDescription>Approve or reject events submitted by clubs, and handle reports from students.</DialogDescription>
        <h3 className="text-sm font-semibold">Reported events ({openReports.length})</h3>
        {openReports.length === 0 && <p className="text-sm text-muted-foreground">No open reports.</p>}
        <ul className="space-y-2">
          {openReports.map((r) => {
            const d = draft(r.id);
            return (
              <li key={r.id} className="space-y-2 rounded-2xl border border-border bg-white/60 p-3">
                <p className="font-medium">{r.event.title}</p>
                <p className="text-xs text-muted-foreground">
                  Reported as {EVENT_REPORT_REASON_LABEL[r.reason]} · by {r.event.createdBy.fullName}
                  {r.event.status !== "APPROVED" && " · no longer approved"}
                </p>
                {r.note && <p className="text-sm">“{r.note}”</p>}
                <ReasonFields reason={d.reason} note={d.note} onReason={(reason) => setDraft(r.id, { reason })} onNote={(note) => setDraft(r.id, { note })} />
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={decideReport.isPending} onClick={() => decideReport.mutate({ id: r.id, action: "DISMISS" })}>
                    Dismiss report
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={decideReport.isPending || (d.reason === "OTHER" && !d.note.trim())}
                    onClick={() => decideReport.mutate({ id: r.id, action: "REMOVE", reason: d.reason, note: d.note.trim() })}
                  >
                    Remove event
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        {decideReport.isError && <p className="text-sm text-destructive">{decideReport.error.message}</p>}

        <h3 className="pt-2 text-sm font-semibold">Waiting for approval</h3>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting for approval.</p>
        ) : (
          <ul className="space-y-2">
            {pending.map((e) => (
              <li key={e.id} className="space-y-2 rounded-2xl border border-border bg-white/60 p-3">
                <CategoryTag category={e.category} />
                <p className="font-medium">{e.title}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {format(new Date(e.startTime), "EEE d MMM, HH:mm", { locale: enGB })}–{hm(e.endTime)} · {BUILDING_LABEL[e.buildingId]} · {e.createdBy.fullName}
                </p>
                {e.description && <p className="text-sm">{e.description}</p>}
                <ReasonFields reason={draft(e.id).reason} note={draft(e.id).note} onReason={(reason) => setDraft(e.id, { reason })} onNote={(note) => setDraft(e.id, { note })} />
                <div className="flex gap-2">
                  <Button size="sm" variant="success" disabled={moderate.isPending} onClick={() => moderate.mutate({ id: e.id, status: "APPROVED" })}>
                    <Check className="h-3.5 w-3.5" /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={moderate.isPending || (draft(e.id).reason === "OTHER" && !draft(e.id).note.trim())}
                    onClick={() => moderate.mutate({ id: e.id, status: "REJECTED", reason: draft(e.id).reason, note: draft(e.id).note.trim() })}
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {moderate.isError && <p className="text-sm text-destructive">{moderate.error.message}</p>}
        <DmReportsQueue />
      </DialogContent>
    </Dialog>
  );
}
