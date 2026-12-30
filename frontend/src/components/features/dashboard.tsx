"use client";

import { useEffect } from "react";
import Link from "next/link";
import { DeleteAccount } from "./delete-account";
import { Button } from "../ui/button";
import type { User } from "@/lib/api";
import { usePresenceHeartbeat } from "@/lib/queries";
import { getSocket } from "@/lib/socket";
import { BuildingDialog } from "./building-dialog";
import { CalendarPanel } from "./calendar-section";
import { CampusMap } from "./campus-map";
import { ChatSection } from "./chat-section";
import { ConnectPanel } from "./connect-panel";
import { EventDialog } from "./event-dialog";
import { Header } from "../layout/header";

export function Dashboard({ user }: { user: User }) {
  const presence = usePresenceHeartbeat(user.role);

  useEffect(() => {
    const socket = getSocket();
    socket.connect();
    return () => {
      socket.disconnect();
    };
  }, [user.id]);

  return (
    <div className="min-h-dvh">
      <Header user={user} />
      {user.role === "STUDENT" && (
        <div role="status" className="mx-auto mb-3 flex max-w-[1480px] flex-wrap items-center gap-3 px-4 text-sm lg:px-6">
          {presence.expired && <span>Your check-in has expired, so you are no longer shown on the map.</span>}
          {presence.failed && <span role="alert">Sharing could not start, so you are not shown on the map. Please try again.</span>}
          {presence.sharing ? (
            <>
              <span>You are shown on the map for up to two hours.</span>
              <Button size="sm" variant="outline" onClick={presence.stop}>
                Stop sharing
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={presence.share}>
              Share my presence for 2 hours
            </Button>
          )}
        </div>
      )}
      <main className="mx-auto grid max-w-[1480px] gap-5 px-4 pb-8 lg:grid-cols-12 lg:px-6">
        <section aria-label="Schedule and recommendations" className="h-[720px] lg:col-span-4 lg:h-[640px]">
          <CalendarPanel user={user} />
        </section>
        <section aria-label="Campus map" className="h-[460px] sm:h-[540px] lg:col-span-8 lg:h-[640px]">
          <CampusMap user={user} />
        </section>
        <section aria-label="Chats" className="h-[600px] lg:col-span-7 lg:h-[500px]">
          <ChatSection user={user} />
        </section>
        <section aria-label="Connect" className="min-h-[300px] lg:col-span-5 lg:h-[500px]">
          <ConnectPanel user={user} />
        </section>
      </main>
      <footer className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-6 text-xs text-muted-foreground lg:px-6">
        <Link className="underline" href="/impressum">Impressum</Link>
        <Link className="underline" href="/datenschutz">Datenschutz</Link>
        <DeleteAccount />
      </footer>
      <EventDialog user={user} />
      <BuildingDialog user={user} />
    </div>
  );
}
