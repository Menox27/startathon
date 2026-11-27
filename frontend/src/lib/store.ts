import { format } from "date-fns";
import { create } from "zustand";
import { DEFAULT_MATCH_COLOR, matchColorKey, type Match, type ProfStatus } from "./api";
import type { CampusId } from "./campus";

type CampusState = {
  connectEnabled: boolean; // opt-in, deliberately not persisted
  simLocation: string;
  profStatus: ProfStatus;
  campus: CampusId;
  day: string; // yyyy-MM-dd, shared by calendar and map highlight
  selectedBuildingId: string | null;
  hoveredBuildingId: string | null; // building of the event under the pointer, lit on the map
  openEventId: string | null;
  activeChatId: string | null;
  setConnectEnabled: (v: boolean) => void;
  setSimLocation: (key: string) => void;
  setProfStatus: (s: ProfStatus) => void;
  setCampus: (campus: CampusId) => void;
  setDay: (day: string) => void;
  selectBuilding: (id: string | null) => void;
  hoverBuilding: (id: string | null) => void;
  openEvent: (id: string | null) => void;
  setActiveChat: (id: string | null) => void;
  /** user-picked bubble colours (faculty / each hobby), kept in localStorage across sessions */
  matchColors: Record<string, string>;
  setMatchColor: (key: string, color: string) => void;
  reset: () => void;
};

const COLORS_KEY = "campusconnect:match-colors";
const savedColors = (): Record<string, string> => {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(COLORS_KEY) ?? "{}");
  } catch {
    return {};
  }
};

const initial = () => ({
  connectEnabled: false,
  simLocation: "bibliothek",
  profStatus: "MESSAGE" as ProfStatus,
  campus: "ignaz" as CampusId,
  day: format(new Date(), "yyyy-MM-dd"),
  selectedBuildingId: null,
  hoveredBuildingId: null,
  openEventId: null,
  activeChatId: null,
});

export const useCampusStore = create<CampusState>((set) => ({
  ...initial(),
  setConnectEnabled: (connectEnabled) => set({ connectEnabled }),
  setSimLocation: (simLocation) => set({ simLocation }),
  setProfStatus: (profStatus) => set({ profStatus }),
  setCampus: (campus) => set({ campus, selectedBuildingId: null }),
  setDay: (day) => set({ day }),
  selectBuilding: (selectedBuildingId) => set({ selectedBuildingId }),
  hoverBuilding: (hoveredBuildingId) => set({ hoveredBuildingId }),
  openEvent: (openEventId) => set({ openEventId }),
  setActiveChat: (activeChatId) => set({ activeChatId }),
  matchColors: savedColors(),
  setMatchColor: (key, color) =>
    set((s) => {
      const matchColors = { ...s.matchColors, [key]: color };
      localStorage.setItem(COLORS_KEY, JSON.stringify(matchColors));
      return { matchColors };
    }),
  reset: () => set(initial()), // keeps matchColors: they are a device preference, not session state
}));

/** Bubble colour for a match: the user's pick, else the default. */
export function useMatchColor() {
  const picked = useCampusStore((s) => s.matchColors);
  return (m: Pick<Match, "kind" | "key">) => picked[matchColorKey(m)] ?? DEFAULT_MATCH_COLOR[matchColorKey(m)] ?? DEFAULT_MATCH_COLOR.FACULTY;
}
