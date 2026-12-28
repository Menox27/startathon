"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Lock, MessageCirclePlus, Plus, Send, User as UserIcon, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, CATEGORY, REPORT_REASON_LABEL, ROLE_LABEL, type EventCategory, type Message, type MyChat, type PublicChannel, type PublicUser, type ReportReason, type User } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useCampusStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { BlocksDialog } from "./my-tools";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Input, Label, NativeSelect } from "../ui/input";

type ChatsResponse = { mine: MyChat[]; publicChannels: PublicChannel[] };

/** Left of every chat name: the topic dot in the event colour code, or a person icon for direct messages. */
function TopicMark({ chat }: { chat: Pick<MyChat, "type" | "category"> }) {
  if (chat.type === "DIRECT") return <UserIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Direct message" />;
  const c = chat.category ? CATEGORY[chat.category] : null;
  return (
    <span
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: c?.color ?? "rgb(18 26 43 / 0.25)" }}
      title={c?.label ?? "No topic"}
      aria-label={c ? `Topic: ${c.label}` : undefined}
    />
  );
}

export function ChatSection({ user }: { user: User }) {
  const qc = useQueryClient();
  const { activeChatId, setActiveChat } = useCampusStore();
  const chats = useQuery({ queryKey: ["chats"], queryFn: () => api<ChatsResponse>("/api/chats") });

  useEffect(() => {
    const socket = getSocket();
    const onChanged = () => qc.invalidateQueries({ queryKey: ["chats"] });
    const onMessage = (m: Message) =>
      qc.setQueryData<{ messages: Message[] }>(["messages", m.roomId], (old) =>
        old && !old.messages.some((x) => x.id === m.id) ? { messages: [...old.messages, m] } : old,
      );
    const onDeleted = ({ id, roomId }: { id: string; roomId: string }) =>
      qc.setQueryData<{ messages: Message[] }>(["messages", roomId], (old) => (old ? { messages: old.messages.filter((m) => m.id !== id) } : old));
    socket.on("chats:changed", onChanged);
    socket.on("message:new", onMessage);
    socket.on("message:deleted", onDeleted);
    return () => {
      socket.off("chats:changed", onChanged);
      socket.off("message:new", onMessage);
      socket.off("message:deleted", onDeleted);
    };
  }, [qc]);

  const join = useMutation({
    mutationFn: (id: string) => api(`/api/chats/${id}/join`, { method: "POST" }),
    onSuccess: async (_d, id) => {
      await qc.invalidateQueries({ queryKey: ["chats"] });
      setActiveChat(id);
    },
  });

  const opened = async (id: string) => {
    await qc.invalidateQueries({ queryKey: ["chats"] });
    setActiveChat(id);
  };
  const active = chats.data?.mine.find((c) => c.id === activeChatId);

  return (
    <Card className="grid h-full overflow-hidden md:grid-cols-[250px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col divide-y divide-border overflow-y-auto border-b border-border bg-white/30 md:border-r md:border-b-0">
        <div className="flex flex-wrap gap-2 p-3">
          <CreateChatDialog user={user} onCreated={opened} />
          {(user.role === "STUDENT" || user.role === "PROFESSOR") && <DirectMessageDialog onCreated={opened} />}
          <BlocksDialog />
        </div>

        <nav aria-label="My chats" className="p-3">
          <h3 className="mb-1.5 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">My chats & private groups</h3>
          {chats.data?.mine.length === 0 && <p className="px-2 text-sm text-muted-foreground">No chats yet.</p>}
          <ul className="divide-y divide-border/70">
            {chats.data?.mine.map((c) => (
              <li key={c.id} className="py-0.5">
                <button
                  onClick={() => setActiveChat(c.id)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 text-left text-sm hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    activeChatId === c.id && "bg-white font-medium shadow-sm",
                  )}
                >
                  <TopicMark chat={c} />
                  <span className="truncate">{c.name}</span>
                  {c.type === "PRIVATE_GROUP" && <Lock className="ml-auto h-3 w-3 shrink-0 text-muted-foreground" aria-label="Private" />}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Public channels" className="p-3">
          <h3 className="mb-1.5 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Clubs & councils</h3>
          <ul className="divide-y divide-border/70">
            {chats.data?.publicChannels.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="flex items-center gap-2.5 break-words">
                    <TopicMark chat={c} />
                    {c.name}
                  </span>
                  <span className="pl-5 text-xs text-muted-foreground">{c.memberCount} {c.memberCount === 1 ? "member" : "members"}</span>
                </span>
                {c.isMember ? (
                  <Button size="sm" variant="ghost" onClick={() => setActiveChat(c.id)}>
                    Open
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" disabled={join.isPending} onClick={() => join.mutate(c.id)}>
                    Join
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </nav>
        {chats.isError && <p className="p-3 text-sm text-destructive">Chats could not be loaded.</p>}
      </aside>

      {active ? (
        <ChatWindow key={active.id} chat={active} user={user} />
      ) : (
        <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">Pick a chat.</div>
      )}
    </Card>
  );
}

function ChatWindow({ chat, user }: { chat: MyChat; user: User }) {
  const messages = useQuery({
    queryKey: ["messages", chat.id],
    queryFn: () => api<{ messages: Message[] }>(`/api/chats/${chat.id}/messages`),
  });
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const count = messages.data?.messages.length ?? 0;
  const qc = useQueryClient();

  const otherId = chat.type === "DIRECT" ? chat.members.find((m) => m.id !== user.id)?.id : undefined;
  const blocks = useQuery({
    queryKey: ["blocks"],
    queryFn: () => api<{ blocks: { id: string }[] }>("/api/blocks").then((d) => d.blocks),
    enabled: !!otherId,
  });
  const blocked = !!otherId && !!blocks.data?.some((b) => b.id === otherId);
  const block = useMutation({
    mutationFn: (id: string) => api(blocked ? `/api/blocks/${id}` : "/api/blocks", blocked ? { method: "DELETE" } : { method: "POST", body: { userId: id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["blocks"] }),
    onError: (e: Error) => setError(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/messages/${id}`, { method: "DELETE" }),
    onSuccess: (_d, id) =>
      qc.setQueryData<{ messages: Message[] }>(["messages", chat.id], (old) => (old ? { messages: old.messages.filter((m) => m.id !== id) } : old)),
    onError: (e: Error) => setError(e.message),
  });

  useEffect(() => {
    getSocket().emit("room:join", chat.id);
  }, [chat.id]);
  // scroll the message list itself; scrollIntoView would also scroll the page and make it jump
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [count]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    getSocket().emit("message:send", { roomId: chat.id, body: draft }, (res: { ok: boolean; error?: string }) => {
      if (res.ok) {
        setDraft("");
        setError(null);
      } else setError(res.error ?? "Could not send");
    });
  };

  return (
    <section className="flex min-h-0 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate font-medium">
            <TopicMark chat={chat} />
            {chat.name}
            {chat.category && <span className="text-xs font-normal" style={{ color: CATEGORY[chat.category].text }}>{CATEGORY[chat.category].label}</span>}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {chat.type === "PRIVATE_GROUP" && "Private · only visible to invited members · "}
            {chat.members.length} {chat.members.length === 1 ? "member" : "members"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {chat.type === "PRIVATE_GROUP" && <InviteDialog chat={chat} />}
          {otherId && (
            <Button size="sm" variant="outline" disabled={block.isPending} onClick={() => block.mutate(otherId)}>
              {blocked ? "Unblock" : "Block"}
            </Button>
          )}
        </div>
      </header>

      <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.isPending && <p className="text-sm text-muted-foreground">Loading messages …</p>}
        {messages.data?.messages.map((m) => {
          const own = m.sender.id === user.id;
          return (
            <div key={m.id} className={cn("flex flex-col", own ? "items-end" : "items-start")}>
              {!own && <span className="mb-0.5 text-xs text-muted-foreground">{m.sender.fullName}</span>}
              <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm", own ? "bg-primary text-primary-foreground" : "bg-white/85 ring-1 ring-border")}>
                <p className="break-words whitespace-pre-wrap">{m.body}</p>
              </div>
              <span className="mt-0.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                {format(new Date(m.createdAt), "HH:mm")}
                {own ? (
                  <button type="button" className="cursor-pointer underline" onClick={() => remove.mutate(m.id)}>
                    Delete
                  </button>
                ) : (
                  <ReportMessage message={m} />
                )}
              </span>
            </div>
          );
        })}
      </div>

      <form onSubmit={send} className="flex gap-2 border-t border-border p-3">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} placeholder="Write a message …" aria-label="Message" />
        <Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim()}>
          <Send className="h-4 w-4" />
        </Button>
      </form>
      {error && <p className="px-3 pb-2 text-xs text-destructive">{error}</p>}
    </section>
  );
}

function ReportMessage({ message }: { message: Message }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("HARASSMENT");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const report = useMutation({
    mutationFn: () => api("/api/reports", { method: "POST", body: { messageId: message.id, reason, note: note.trim() || undefined } }),
    onSuccess: () => setSent(true),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setSent(false);
        setNote("");
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className="cursor-pointer underline">
          Report
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Report this message</DialogTitle>
        <DialogDescription>
          The office receives a copy of this message with your report. Nothing else from the chat is shared.
        </DialogDescription>
        {sent ? (
          <p className="text-sm text-success">Thank you. The report has been sent.</p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              report.mutate();
            }}
          >
            <Label>
              Reason
              <NativeSelect aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
                {(Object.keys(REPORT_REASON_LABEL) as ReportReason[]).map((r) => (
                  <option key={r} value={r}>
                    {REPORT_REASON_LABEL[r]}
                  </option>
                ))}
              </NativeSelect>
            </Label>
            <Label>
              Note (optional)
              <Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Label>
            {report.isError && <p className="text-sm text-destructive">{report.error.message}</p>}
            <Button type="submit" disabled={report.isPending}>
              Send report
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function UserSearch({ onPick, exclude = [], dmOnly }: { onPick: (u: PublicUser) => void; exclude?: string[]; dmOnly?: boolean }) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const users = useQuery({
    queryKey: ["users", term],
    queryFn: () => api<{ users: PublicUser[] }>(`/api/users?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });
  const results = (users.data?.users ?? []).filter((u) => !exclude.includes(u.id) && (!dmOnly || u.role === "STUDENT" || u.role === "PROFESSOR"));

  return (
    <div className="space-y-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name (min. 2 characters)" aria-label="Find a person" />
      {term.length >= 2 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto">
          {results.length === 0 && !users.isPending && <li className="text-sm text-muted-foreground">Nobody found.</li>}
          {results.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onPick(u)}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2 py-1.5 text-sm hover:bg-black/5"
              >
                {u.fullName}
                <span className="text-xs text-muted-foreground">{ROLE_LABEL[u.role]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateChatDialog({ user, onCreated }: { user: User; onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"PRIVATE_GROUP" | "PUBLIC_CLUB">("PRIVATE_GROUP");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<EventCategory>("STUDY");
  const [members, setMembers] = useState<PublicUser[]>([]);
  const canCreatePublic = user.role === "CLUB" || user.role === "COUNCIL" || user.role === "OFFICE";

  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>("/api/chats", {
        method: "POST",
        body: type === "PRIVATE_GROUP" ? { type, name, category, memberIds: members.map((m) => m.id) } : { type, name, category },
      }),
    onSuccess: ({ id }) => {
      setOpen(false);
      setName("");
      setMembers([]);
      onCreated(id);
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-3.5 w-3.5" /> New group
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{type === "PRIVATE_GROUP" ? "Create a private group" : "Create a public channel"}</DialogTitle>
        <DialogDescription>
          {type === "PRIVATE_GROUP"
            ? "Private groups never show up in search. Only invited members can see them."
            : "Public channels are visible to everyone and can be joined with one click."}
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          {canCreatePublic && (
            <div className="flex gap-2" role="radiogroup" aria-label="Type">
              {(["PRIVATE_GROUP", "PUBLIC_CLUB"] as const).map((t) => (
                <Button key={t} type="button" size="sm" variant={type === t ? "default" : "outline"} onClick={() => setType(t)} aria-pressed={type === t}>
                  {t === "PRIVATE_GROUP" ? "Private group" : "Public channel"}
                </Button>
              ))}
            </div>
          )}
          <Label>
            Name
            <Input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Topic</legend>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(CATEGORY) as EventCategory[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={cn(
                    "flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    category === c ? "bg-white shadow-sm ring-foreground/30" : "bg-white/50 ring-border hover:bg-white",
                  )}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: CATEGORY[c].color }} aria-hidden />
                  {CATEGORY[c].label}
                </button>
              ))}
            </div>
          </fieldset>
          {type === "PRIVATE_GROUP" && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Invite members</p>
              {members.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => setMembers(members.filter((x) => x.id !== m.id))}
                      className="cursor-pointer rounded-full bg-secondary px-2.5 py-0.5 text-xs text-secondary-foreground"
                      title="Remove"
                    >
                      {m.fullName} ×
                    </button>
                  ))}
                </div>
              )}
              <UserSearch exclude={members.map((m) => m.id)} onPick={(u) => setMembers([...members, u])} />
            </div>
          )}
          {create.isError && <p className="text-sm text-destructive">{create.error.message}</p>}
          <Button type="submit" disabled={create.isPending || !name.trim()}>
            Create
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DirectMessageDialog({ onCreated }: { onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const start = useMutation({
    mutationFn: (userId: string) => api<{ id: string }>("/api/chats", { method: "POST", body: { type: "DIRECT", userId } }),
    onSuccess: ({ id }) => {
      setOpen(false);
      onCreated(id);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <MessageCirclePlus className="h-3.5 w-3.5" /> DM
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Direct message</DialogTitle>
        <DialogDescription>1:1 chat with students and professors.</DialogDescription>
        <UserSearch dmOnly onPick={(u) => start.mutate(u.id)} />
        {start.isError && <p className="text-sm text-destructive">{start.error.message}</p>}
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({ chat }: { chat: MyChat }) {
  const qc = useQueryClient();
  const [invited, setInvited] = useState<string | null>(null);
  const invite = useMutation({
    mutationFn: (u: PublicUser) => api(`/api/chats/${chat.id}/invite`, { method: "POST", body: { userId: u.id } }),
    onSuccess: (_d, u) => {
      setInvited(u.fullName);
      qc.invalidateQueries({ queryKey: ["chats"] });
    },
  });
  return (
    <Dialog onOpenChange={() => setInvited(null)}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <UserPlus className="h-3.5 w-3.5" /> Invite
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Invite to “{chat.name}”</DialogTitle>
        <DialogDescription>Only members can invite new people.</DialogDescription>
        <UserSearch exclude={chat.members.map((m) => m.id)} onPick={(u) => invite.mutate(u)} />
        {invited && <p className="text-sm text-success">{invited} has been invited.</p>}
        {invite.isError && <p className="text-sm text-destructive">{invite.error.message}</p>}
      </DialogContent>
    </Dialog>
  );
}
