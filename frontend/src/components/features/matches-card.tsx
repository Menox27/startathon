"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EyeOff, MessageCircle, Sparkles } from "lucide-react";
import { useState } from "react";
import { api, ageFromBirthYear, ApiError, minAgeFromBirthYear, type User } from "@/lib/api";
import { useCampusStore } from "@/lib/store";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

export type MatchItem = {
  user: { id: string; fullName: string; program: string | null };
  ageRange: string;
  score: number;
  reason: string;
};

/** "People like you": only students who opted in are suggested, each with the reason. Students can opt out or hide any suggestion. */
export function MatchesCard({ user }: { user: User }) {
  const qc = useQueryClient();
  const setActiveChat = useCampusStore((s) => s.setActiveChat);
  const [error, setError] = useState<string | null>(null);
  const matches = useQuery({
    queryKey: ["matches"],
    queryFn: () => api<{ matches: MatchItem[] }>("/api/matches").then((d) => d.matches),
    enabled: user.matchingOptIn,
  });

  const optIn = useMutation({
    mutationFn: (value: boolean) => api<{ user: User }>("/api/users/me/matching", { method: "PATCH", body: { matchingOptIn: value } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["matches"] });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Could not change the setting."),
  });
  const hide = useMutation({
    mutationFn: (id: string) => api(`/api/matches/${id}/dismiss`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["matches"] }),
  });
  const message = useMutation({
    mutationFn: (id: string) => api<{ id: string }>("/api/chats", { method: "POST", body: { type: "DIRECT", userId: id } }),
    onSuccess: (room) => {
      setActiveChat(room.id);
      qc.invalidateQueries({ queryKey: ["chats"] });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Could not open the chat."),
  });

  // Same lowest-possible-age rule as the server: the birthday is unknown, so the switch stays off until the year is over.
  const age = user.birthYear ? minAgeFromBirthYear(user.birthYear) : null;
  const adult = age !== null && age >= 18;

  return (
    <section className="mx-5 mt-4 space-y-3 rounded-2xl bg-white/60 p-4 ring-1 ring-border" aria-label="People like you">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="h-4 w-4 text-primary" /> Suggest me to other students
          </p>
          <p className="text-xs text-muted-foreground">
            Off by default. Suggestions appear only when both of you opted in, and each one says why.
          </p>
          {!adult && <p className="text-xs text-muted-foreground">Available from 18 years of age.</p>}
        </div>
        <Switch
          aria-label="Suggest me to other students"
          checked={user.matchingOptIn}
          disabled={!adult || optIn.isPending}
          onCheckedChange={(v) => optIn.mutate(v)}
        />
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {user.matchingOptIn && (
        <>
          {matches.isPending && <p className="text-sm text-muted-foreground">Loading suggestions …</p>}
          {matches.data?.length === 0 && <p className="text-sm text-muted-foreground">No suggestions yet.</p>}
          <ul className="space-y-2">
            {matches.data?.map((m) => (
              <li key={m.user.id} className="space-y-2 rounded-xl bg-white/70 p-3 ring-1 ring-border">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {m.user.fullName}
                    <span className="font-normal text-muted-foreground"> · {m.ageRange} · {m.user.program ?? "Student"}</span>
                  </p>
                  <span className="text-xs text-muted-foreground tabular-nums">{Math.round(m.score * 100)} %</span>
                </div>
                <p className="text-xs text-muted-foreground">{m.reason}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={message.isPending} onClick={() => message.mutate(m.user.id)}>
                    <MessageCircle className="h-3.5 w-3.5" /> Message
                  </Button>
                  <Button size="sm" variant="ghost" disabled={hide.isPending} onClick={() => hide.mutate(m.user.id)}>
                    <EyeOff className="h-3.5 w-3.5" /> Hide
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
