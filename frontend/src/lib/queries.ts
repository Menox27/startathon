import { useQuery, useQueryClient } from "@tanstack/react-query";
import { endOfDay, parseISO, startOfDay } from "date-fns";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Building, type CampusEvent, type Course, type Recommendation, type Role, type User } from "./api";
import { locateBuilding, SIM_LOCATIONS } from "./campus";
import { useCampusStore } from "./store";

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return (await api<{ user: User }>("/api/auth/me")).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
  });

export const useBuildings = () =>
  useQuery({
    queryKey: ["buildings"],
    queryFn: () => api<{ buildings: Building[] }>("/api/buildings"),
    select: (d) => d.buildings,
    refetchInterval: 30_000,
  });

// shortcut: loads every visible event once and filters per day client-side; switch to ?from&to ranges when there are thousands.
export const useEvents = () =>
  useQuery({
    queryKey: ["events", "all"],
    queryFn: () => api<{ events: CampusEvent[] }>("/api/events"),
    select: (d) => d.events,
    refetchInterval: 30_000,
  });

export const overlapsDay = (e: CampusEvent, day: string) =>
  new Date(e.startTime) <= endOfDay(parseISO(day)) && new Date(e.endTime) >= startOfDay(parseISO(day));

export const sharesLocation = (role: Role) => role === "STUDENT" || role === "PROFESSOR";

/**
 * The building the (simulated) device is in, or null outside every building. Only students are located
 * automatically (anonymous sharing, agreed at sign-in). Professors publish a status by hand instead.
 */
export function useCurrentBuilding(role: Role) {
  const { simLocation } = useCampusStore();
  return role === "STUDENT" ? locateBuilding(SIM_LOCATIONS[simLocation].gps) : null;
}

export const useCourses = () =>
  useQuery({ queryKey: ["courses"], queryFn: () => api<{ courses: Course[] }>("/api/courses"), select: (d) => d.courses });

export const useRecommendations = () =>
  useQuery({
    queryKey: ["recommendations"],
    queryFn: () => api<{ recommendations: Recommendation[] }>("/api/recommendations"),
    select: (d) => d.recommendations,
  });

/**
 * A student's presence is shared only after an explicit check-in, which lasts two hours and is not extended by the
 * heartbeat. Every 60 s the heartbeat sends `{ buildingId }` only. When the server reports the check-in expired,
 * sharing stops and `expired` turns true until the student checks in again. Never coordinates.
 */
export function usePresenceHeartbeat(role: Role) {
  const buildingId = useCurrentBuilding(role);
  const qc = useQueryClient();
  const active = useRef(false);
  const [expired, setExpired] = useState(false);
  // Off until the student presses the button. Opening the app never shares anything.
  const [sharing, setSharing] = useState(false);
  // true when the last check-in was refused or failed: sharing did not start
  const [failed, setFailed] = useState(false);
  // bumping this re-runs the effect, which checks in again and restarts the heartbeat
  const [attempt, setAttempt] = useState(0);
  const refresh = () => qc.invalidateQueries({ queryKey: ["buildings"] });

  useEffect(() => {
    if (!sharing || !buildingId) {
      if (active.current) {
        active.current = false;
        api("/api/presence", { method: "DELETE" }).then(refresh, () => {});
      }
      setExpired(false);
      return;
    }
    active.current = true;
    setExpired(false);
    setFailed(false);
    // The check-in is async: a cleanup that runs before it answers must stop the timer it would start.
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      cancelled = true;
      clearInterval(timer);
    };
    const beat = () =>
      api("/api/presence/heartbeat", { method: "POST", body: { buildingId } }).then(refresh, (e: unknown) => {
        if (e instanceof ApiError && e.status === 409) {
          stop();
          setExpired(true);
          refresh();
        }
      });
    // a fresh building means a fresh check-in; the heartbeat then keeps it alive for the rest of the two hours
    api("/api/presence/checkin", { method: "POST", body: { buildingId } }).then(() => {
      if (cancelled) return;
      refresh();
      timer = setInterval(beat, 60_000);
    }, () => {
      // Not established: sharing does not start, and the student is told.
      if (!cancelled) {
        setSharing(false);
        setFailed(true);
      }
    });
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, buildingId, role, qc, attempt]);

  return {
    sharing,
    expired,
    failed,
    /** Explicit start (button press): a fresh two-hour check-in. */
    share: () => {
      setExpired(false);
      setAttempt((n) => n + 1);
      setSharing(true);
    },
    stop: () => setSharing(false),
  };
}
