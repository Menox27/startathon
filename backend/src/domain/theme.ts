/**
 * Tenant colour theme with a WCAG 2.2 contrast check. A theme is only saved if every text colour reaches AA (4.5:1)
 * on the surface it sits on, and the primary colour reaches 3:1 against the background (UI component contrast).
 */
import { z } from "zod";

export const DEFAULT_THEME = {
  background: "#e9edf5",
  foreground: "#121a2b",
  primary: "#2b4fd8",
  primaryForeground: "#ffffff",
  mutedForeground: "#4f5b72",
  destructive: "#c42b36",
  success: "#0d6a3c",
  warning: "#a65408",
} as const;

export type Theme = { [K in keyof typeof DEFAULT_THEME]: string };
export const THEME_KEYS = Object.keys(DEFAULT_THEME) as (keyof Theme)[];

export const themeSchema = z
  .object(Object.fromEntries(THEME_KEYS.map((k) => [k, z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use #rrggbb")])) as Record<keyof Theme, z.ZodString>)
  .strict();

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

type Pair = { label: string; fg: keyof Theme; bg: keyof Theme; min: number };
export const CONTRAST_PAIRS: Pair[] = [
  { label: "text on background", fg: "foreground", bg: "background", min: 4.5 },
  { label: "muted text on background", fg: "mutedForeground", bg: "background", min: 4.5 },
  { label: "error text on background", fg: "destructive", bg: "background", min: 4.5 },
  { label: "success text on background", fg: "success", bg: "background", min: 4.5 },
  { label: "warning text on background", fg: "warning", bg: "background", min: 4.5 },
  { label: "text on primary buttons", fg: "primaryForeground", bg: "primary", min: 4.5 },
  { label: "primary control against background", fg: "primary", bg: "background", min: 3 },
];

export type ContrastFailure = { pair: string; ratio: number; required: number };

export function checkTheme(theme: Theme): { ok: boolean; failures: ContrastFailure[] } {
  const failures = CONTRAST_PAIRS.flatMap(({ label, fg, bg, min }) => {
    const ratio = contrast(theme[fg], theme[bg]);
    return ratio >= min ? [] : [{ pair: label, ratio: Math.round(ratio * 100) / 100, required: min }];
  });
  return { ok: failures.length === 0, failures };
}
