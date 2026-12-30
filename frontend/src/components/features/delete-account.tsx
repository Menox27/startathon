"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Input, Label } from "../ui/input";

/** Deletes the account. Typing DELETE is the explicit confirmation. Everything personal is removed at once. */
export function DeleteAccount() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const remove = useMutation({
    mutationFn: () => api("/api/users/me", { method: "DELETE", body: { confirm: "DELETE" } }),
    onSuccess: () => {
      // the session is revoked on the server: go back to the sign-in screen with an empty cache
      qc.clear();
      qc.setQueryData(["me"], null);
      window.location.reload();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          Delete account
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Delete your account?</DialogTitle>
        <DialogDescription>
          Your name, university ID, profile, chats and messages, timetable and event sign-ups are removed immediately. Events you created stay, shown as “Gelöschtes
          Konto”. This cannot be undone.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            remove.mutate();
          }}
        >
          <Label>
            Type DELETE to confirm
            <Input aria-label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </Label>
          {remove.isError && <p className="text-sm text-destructive">{remove.error.message}</p>}
          <Button type="submit" variant="destructive" disabled={typed !== "DELETE" || remove.isPending}>
            Delete my account
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
