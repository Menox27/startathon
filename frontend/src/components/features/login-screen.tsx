"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, GraduationCap, Landmark, Presentation, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { api, ApiError, ROLE_LABEL, type Persona, type User } from "@/lib/api";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input, Label } from "../ui/input";

const MAIN = ["student", "prof", "council", "club", "office"];
const ICON = { STUDENT: GraduationCap, PROFESSOR: Presentation, CLUB: Users, COUNCIL: Landmark, OFFICE: Building2 };

export function LoginScreen() {
  const qc = useQueryClient();
  const personas = useQuery({
    queryKey: ["personas"],
    queryFn: () => api<{ personas: Persona[] }>("/api/auth/personas"),
    retry: false,
  });
  const login = useMutation({
    mutationFn: (persona: string) => api<{ user: User }>("/api/auth/mock-sso", { method: "POST", body: { persona } }),
    onSuccess: (d) => qc.setQueryData(["me"], d.user),
  });
  const [kNumber, setKNumber] = useState("");
  const kLogin = useMutation({
    mutationFn: (value: string) => api<{ user: User }>("/api/auth/k-number", { method: "POST", body: { kNumber: value } }),
    onSuccess: (d) => qc.setQueryData(["me"], d.user),
  });

  const list = personas.data?.personas ?? [];
  const main = list.filter((p) => MAIN.includes(p.key));
  const extra = list.filter((p) => !MAIN.includes(p.key));

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-2xl space-y-8">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">CampusConnect</h1>
          <p className="text-muted-foreground">Sign in with your university account</p>
        </div>

        <Card className="space-y-5 p-6">
          <div className="flex items-start gap-3 rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Demo SSO: name, role and faculty come from the university login and can't be changed in the app. Students
              agree to share the building they're in – anonymously – by signing in.
            </p>
          </div>

          {personas.isError && (
            <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              Backend not reachable. Is the server running on {process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}?
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {main.map((p) => {
              const Icon = ICON[p.role];
              return (
                <button
                  key={p.key}
                  onClick={() => login.mutate(p.key)}
                  disabled={login.isPending}
                  className="flex cursor-pointer flex-col items-start gap-3 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary hover:bg-secondary/60 disabled:opacity-50"
                >
                  <Icon className="h-5 w-5 text-primary" />
                  <span>
                    <span className="block font-medium">{p.fullName}</span>
                    <span className="text-xs text-muted-foreground">{ROLE_LABEL[p.role]}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (kNumber.trim()) kLogin.mutate(kNumber.trim());
            }}
          >
            <Label>
              Demo K-number <span className="font-normal text-muted-foreground">(e.g. k100901, a new student who goes through onboarding)</span>
              <div className="flex gap-2">
                <Input value={kNumber} onChange={(e) => setKNumber(e.target.value)} placeholder="k100901" autoComplete="off" />
                <Button type="submit" variant="outline" disabled={kLogin.isPending || !kNumber.trim()}>
                  Sign in
                </Button>
              </div>
            </Label>
            {kLogin.isError && (
              <p className="text-sm text-destructive">
                {kLogin.error instanceof ApiError ? kLogin.error.message : "Sign-in failed."}
              </p>
            )}
          </form>

          {extra.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              More demo accounts:
              {extra.map((p) => (
                <button
                  key={p.key}
                  onClick={() => login.mutate(p.key)}
                  className="cursor-pointer rounded-full border border-border px-3 py-1 text-foreground hover:bg-muted"
                >
                  {p.fullName}
                </button>
              ))}
            </div>
          )}

          {login.isError && <p className="text-sm text-destructive">Sign-in failed: {login.error.message}</p>}
        </Card>
        <p className="text-center text-xs text-muted-foreground">
          <a className="underline" href="/datenschutz">Privacy</a> · <a className="underline" href="/impressum">Imprint</a>
        </p>
      </div>
    </main>
  );
}
