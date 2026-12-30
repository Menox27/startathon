"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  api,
  ApiError,
  FACULTY_LABEL,
  minAgeFromBirthYear,
  INTEREST_LABEL,
  INTERESTS,
  LANGUAGE_CODES,
  LANGUAGE_LABEL,
  LANGUAGE_LEVELS,
  type Interest,
  type LanguageCode,
  type LanguageLevel,
  type User,
  type UserLanguage,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input, Label, NativeSelect } from "../ui/input";
import { Switch } from "../ui/switch";

const STEPS = ["Basics", "Interests", "Languages", "Privacy"] as const;
const MIN_AGE = 16;
const MATCHING_MIN_AGE = 18;
const thisYear = () => new Date().getFullYear();

/** Four-step onboarding wizard. The server validates everything again; this only guides the user. */
export function Onboarding({ user }: { user: User }) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [birthYear, setBirthYear] = useState<string>(user.birthYear ? String(user.birthYear) : "");
  const [program, setProgram] = useState(user.program ?? "");
  const [interests, setInterests] = useState<Interest[]>(user.interests);
  const [languages, setLanguages] = useState<UserLanguage[]>(
    user.languages.length ? user.languages : [{ code: "de", level: "C1" }],
  );
  const [matchingOptIn, setMatchingOptIn] = useState(false);
  const [terms, setTerms] = useState(false);

  const year = Number(birthYear);
  const yearValid = Number.isInteger(year) && year >= thisYear() - 100 && year <= thisYear();
  // Same lowest-possible-age rule as the server (the birthday is unknown).
  const age = yearValid ? minAgeFromBirthYear(year) : null;
  const tooYoung = age !== null && age < MIN_AGE;
  const canMatch = age !== null && age >= MATCHING_MIN_AGE;

  const basicsOk = yearValid && !tooYoung && program.trim().length >= 2;
  const languagesOk = languages.length > 0 && new Set(languages.map((l) => l.code)).size === languages.length;

  const save = useMutation({
    mutationFn: () =>
      api<{ user: User }>("/api/users/me/onboarding", {
        method: "POST",
        body: {
          birthYear: year,
          program: program.trim(),
          interests,
          languages,
          matchingOptIn: canMatch && matchingOptIn,
          termsAccepted: true,
        },
      }),
    onSuccess: (d) => qc.setQueryData(["me"], d.user),
  });

  const toggleInterest = (i: Interest) =>
    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));

  const updateLanguage = (index: number, patch: Partial<UserLanguage>) =>
    setLanguages((cur) => cur.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const canNext = step === 0 ? basicsOk : step === 2 ? languagesOk : true;
  const canFinish = terms && basicsOk && languagesOk && !save.isPending;

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-xl space-y-6 p-6">
        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Step {step + 1} of {STEPS.length}
          </p>
          <h1 className="text-xl font-semibold tracking-tight">Set up your profile, {user.fullName}</h1>
          <ol className="mt-3 flex gap-2" aria-label="Progress">
            {STEPS.map((name, i) => (
              <li
                key={name}
                aria-current={i === step ? "step" : undefined}
                className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")}
              >
                <span className="sr-only">{name}</span>
              </li>
            ))}
          </ol>
        </div>

        {step === 0 && (
          <section className="space-y-4">
            <Label>
              Birth year
              <Input
                type="number"
                inputMode="numeric"
                min={thisYear() - 100}
                max={thisYear()}
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value)}
                placeholder={`e.g. ${thisYear() - 20}`}
              />
              <span className="text-xs font-normal text-muted-foreground">
                We store only the year, never your exact date of birth.
              </span>
            </Label>
            {tooYoung && (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                CampusConnect is available from {MIN_AGE} years of age.
              </p>
            )}
            <Label>
              Study programme
              <Input value={program} onChange={(e) => setProgram(e.target.value)} maxLength={80} placeholder="e.g. Mechatronics B.Eng." />
            </Label>
            <p className="text-sm text-muted-foreground">
              Faculty: {user.faculty ? FACULTY_LABEL[user.faculty] : "not set"} (from your university login)
            </p>
          </section>
        )}

        {step === 1 && (
          <section className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Pick what you like. These tags drive your event suggestions. Free text isn&apos;t possible on purpose.
            </p>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((i) => {
                const on = interests.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleInterest(i)}
                    className={cn(
                      "cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted",
                    )}
                  >
                    {INTEREST_LABEL[i]}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="space-y-3">
            <p className="text-sm text-muted-foreground">Languages you speak, with your level (CEFR).</p>
            {languages.map((lang, index) => (
              <div key={index} className="flex items-end gap-2">
                <Label className="flex-1">
                  Language
                  <NativeSelect value={lang.code} onChange={(e) => updateLanguage(index, { code: e.target.value as LanguageCode })}>
                    {LANGUAGE_CODES.map((code) => (
                      <option key={code} value={code} disabled={languages.some((l, j) => j !== index && l.code === code)}>
                        {LANGUAGE_LABEL[code]}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
                <Label className="w-28">
                  Level
                  <NativeSelect value={lang.level} onChange={(e) => updateLanguage(index, { level: e.target.value as LanguageLevel })}>
                    {LANGUAGE_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${LANGUAGE_LABEL[lang.code]}`}
                  disabled={languages.length === 1}
                  onClick={() => setLanguages((cur) => cur.filter((_, j) => j !== index))}
                >
                  Remove
                </Button>
              </div>
            ))}
            {languages.length < LANGUAGE_CODES.length && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const free = LANGUAGE_CODES.find((c) => !languages.some((l) => l.code === c));
                  if (free) setLanguages((cur) => [...cur, { code: free, level: "B1" }]);
                }}
              >
                Add language
              </Button>
            )}
          </section>
        )}

        {step === 3 && (
          <section className="space-y-4">
            <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
              <div className="space-y-1">
                <p className="font-medium">Suggest me to other students</p>
                <p className="text-sm text-muted-foreground">
                  Off by default. Only people who also opted in can be suggested to each other, with the reason shown. You can
                  switch this off at any time.
                </p>
                {!canMatch && (
                  <p className="text-sm text-muted-foreground">Not available under {MATCHING_MIN_AGE}.</p>
                )}
              </div>
              <Switch aria-label="Suggest me to other students" checked={canMatch && matchingOptIn} disabled={!canMatch} onCheckedChange={setMatchingOptIn} />
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
              <span>I accept the terms of use and the privacy notice. (Required)</span>
            </label>
            {save.isError && (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {save.error instanceof ApiError ? save.error.message : "Could not save your profile."}
              </p>
            )}
          </section>
        )}

        <div className="flex justify-between pt-2">
          <Button variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
              Next
            </Button>
          ) : (
            <Button disabled={!canFinish} onClick={() => save.mutate()}>
              {save.isPending ? "Saving …" : "Finish"}
            </Button>
          )}
        </div>
      </Card>
    </main>
  );
}
