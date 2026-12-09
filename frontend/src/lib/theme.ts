import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Colour names from the server, mapped to the CSS variables in globals.css. The server checks WCAG AA. */
const VARIABLE_BY_KEY: Record<string, string> = {
  background: "--background",
  foreground: "--foreground",
  primary: "--primary",
  primaryForeground: "--primary-foreground",
  mutedForeground: "--muted-foreground",
  destructive: "--destructive",
  success: "--success",
  warning: "--warning",
};

export type TenantTheme = { name: string; theme: Record<string, string> };

/** Applies the university's colours on load. Without an answer, the stylesheet defaults stay. */
export function useTenantTheme() {
  const q = useQuery({ queryKey: ["theme"], queryFn: () => api<TenantTheme>("/api/theme"), staleTime: 5 * 60_000, retry: false });
  useEffect(() => {
    if (!q.data) return;
    const root = document.documentElement;
    for (const [key, variable] of Object.entries(VARIABLE_BY_KEY)) {
      const value = q.data.theme[key];
      if (value) root.style.setProperty(variable, value);
    }
  }, [q.data]);
  return q.data;
}
