export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type Role = "STUDENT" | "PROFESSOR" | "CLUB" | "COUNCIL" | "OFFICE";
export type Faculty = "MECHANICAL" | "ELECTRICAL" | "COMPUTER_SCIENCE" | "BUSINESS";
export type Interest = (typeof INTERESTS)[number];
export type LanguageCode = (typeof LANGUAGE_CODES)[number];
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];
export type UserLanguage = { code: LanguageCode; level: LanguageLevel };
export type User = {
  id: string;
  uniId: string;
  fullName: string;
  role: Role;
  faculty: Faculty | null;
  interests: Interest[];
  birthYear: number | null;
  program: string | null;
  languages: UserLanguage[];
  matchingOptIn: boolean;
  /** null until the onboarding wizard is completed */
  onboardedAt: string | null;
  /** professors only: who may message them */
  dmPolicy: DmPolicy;
};
export type DmPolicy = "ALL" | "OPEN_ONLY" | "OFF";
export const DM_POLICY_LABEL: Record<DmPolicy, string> = {
  ALL: "Everyone who may message me",
  OPEN_ONLY: "Only while I show green",
  OFF: "Nobody (no direct messages)",
};
export type ReportReason = "HARASSMENT" | "SPAM" | "SEXUAL" | "THREAT" | "OTHER";
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  HARASSMENT: "Harassment",
  SPAM: "Spam",
  SEXUAL: "Sexual content",
  THREAT: "Threat",
  OTHER: "Something else",
};
export type PublicUser = { id: string; fullName: string; role: Role };
export type Persona = { key: string; uniId: string; fullName: string; role: Role };
export type EventStatus = "PENDING" | "APPROVED" | "REJECTED";
export type RejectReason = "INAPPROPRIATE" | "MISLEADING" | "SPAM" | "NOT_UNIVERSITY" | "DUPLICATE" | "OTHER";
export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  INAPPROPRIATE: "Inappropriate content",
  MISLEADING: "Misleading information",
  SPAM: "Spam or advertising",
  NOT_UNIVERSITY: "Not a university event",
  DUPLICATE: "Duplicate of another event",
  OTHER: "Other (please explain)",
};
export type EventReportReason = "MISLEADING" | "SPAM" | "INAPPROPRIATE" | "UNSAFE" | "OTHER";
export const EVENT_REPORT_REASON_LABEL: Record<EventReportReason, string> = {
  MISLEADING: "Misleading",
  SPAM: "Spam",
  INAPPROPRIATE: "Inappropriate",
  UNSAFE: "Unsafe",
  OTHER: "Something else",
};
export type EventReportItem = {
  id: string;
  reason: EventReportReason;
  note: string | null;
  createdAt: string;
  event: { id: string; title: string; status: EventStatus; createdBy: { fullName: string } };
};
export type EventCategory = "STUDY" | "LEISURE" | "TRAINING" | "CLUB" | "CAREER";
export type CampusEvent = {
  id: string;
  title: string;
  description: string | null;
  buildingId: string;
  startTime: string;
  endTime: string;
  status: EventStatus;
  /** set only on rejected events; visible to the creator */
  rejectionReason: RejectReason | null;
  rejectionNote: string | null;
  category: EventCategory;
  tags: Interest[];
  faculty: Faculty | null;
  group: { id: string; name: string | null } | null;
  createdBy: PublicUser;
  attendees: { user: PublicUser }[];
};
export type Recommendation = { event: CampusEvent; reasons: { group: boolean; faculty: boolean; interests: Interest[] } };
export type Course = { id: string; title: string; weekday: number; start: string; end: string; room: string; buildingId: string; lecturer: PublicUser | null };
export type Building = {
  id: string;
  name: string;
  description: string | null;
  /** only people who share the viewer's faculty or an interest; no total head count */
  matches: Match[];
  professors: { user: PublicUser; status: ProfStatus; locationNote: string | null; expiresAt: string }[];
};
/** red: do not disturb, yellow: write me, green: come sit with me */
export type ProfStatus = "BUSY" | "MESSAGE" | "OPEN";
export const PROF_STATUS: Record<ProfStatus, { label: string; hint: string; color: string }> = {
  BUSY: { label: "Do not disturb", hint: "You're shown on the map, but please nobody approach you.", color: "#E5484D" },
  MESSAGE: { label: "Message me", hint: "Students can send you a direct message.", color: "#F5B800" },
  OPEN: { label: "Come sit with me", hint: "Students are welcome to drop by and talk to you.", color: "#30A46C" },
};
export type ChatType = "PUBLIC_CLUB" | "PRIVATE_GROUP" | "DIRECT";
export type MyChat = { id: string; type: ChatType; category: EventCategory | null; name: string | null; members: PublicUser[] };
export type PublicChannel = { id: string; type: ChatType; category: EventCategory | null; name: string | null; memberCount: number; isMember: boolean };
export type Message = { id: string; roomId: string; body: string; createdAt: string; sender: PublicUser };

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Student",
  PROFESSOR: "Professor",
  CLUB: "Club",
  COUNCIL: "Student council",
  OFFICE: "University office",
};

export const FACULTY_LABEL: Record<Faculty, string> = {
  MECHANICAL: "Mechanical Engineering",
  ELECTRICAL: "Electrical Engineering",
  COMPUTER_SCIENCE: "Computer Science",
  BUSINESS: "Business & Engineering",
};

/** Event colour code, used everywhere an event appears. `text` is a darker shade that passes contrast on white. */
export const CATEGORY: Record<EventCategory, { label: string; color: string; text: string }> = {
  STUDY: { label: "Study", color: "#2B63D9", text: "#1F4FB8" },
  LEISURE: { label: "Leisure", color: "#E5484D", text: "#C02F35" },
  TRAINING: { label: "Training", color: "#2F9E5B", text: "#217A45" },
  CLUB: { label: "Club", color: "#E0A800", text: "#8A6500" },
  CAREER: { label: "Career", color: "#8E4EC6", text: "#7238A8" },
};

/** count is already rounded (steps of 5, hidden below 5). simulated is true for demo crowd numbers. */
export type Match = { kind: "FACULTY" | "INTEREST"; key: string; count: number; simulated?: boolean };
/** Colours for the map bubbles. All dark enough for white numbers. */
export const MATCH_PALETTE = ["#2B63D9", "#DC2626", "#DB2777", "#7C3AED", "#0F766E", "#EA580C", "#0891B2", "#C026D3", "#16A34A", "#A16207", "#475569"];
/** Defaults: your studies blue (like study events), every hobby its own colour so they can be told apart on the map. */
export const DEFAULT_MATCH_COLOR: Record<string, string> = {
  FACULTY: "#2B63D9",
  SPORTS: "#DC2626",
  MUSIC: "#DB2777",
  GAMING: "#7C3AED",
  TECH: "#0F766E",
  STARTUPS: "#EA580C",
  LANGUAGES: "#0891B2",
  ART: "#C026D3",
  OUTDOORS: "#16A34A",
  CAREER: "#A16207",
  SOCIAL: "#475569",
};
/** Colour key of a match: all faculties share one ("FACULTY"), each interest has its own. */
export const matchColorKey = (m: Pick<Match, "kind" | "key">) => (m.kind === "FACULTY" ? "FACULTY" : m.key);
export const matchLabel = (m: Match) => (m.kind === "FACULTY" ? FACULTY_LABEL[m.key as Faculty] : INTEREST_LABEL[m.key as Interest]);

export const INTERESTS = ["SPORTS", "MUSIC", "GAMING", "TECH", "STARTUPS", "LANGUAGES", "ART", "OUTDOORS", "CAREER", "SOCIAL"] as const;
export const LANGUAGE_CODES = ["de", "en", "fr", "es", "it", "pl", "tr", "ru", "zh", "ar"] as const;
export const LANGUAGE_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const LANGUAGE_LABEL: Record<LanguageCode, string> = {
  de: "German",
  en: "English",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pl: "Polish",
  tr: "Turkish",
  ru: "Russian",
  zh: "Chinese",
  ar: "Arabic",
};
/** Age in whole years from a birth year, as the server computes it. */
export const ageFromBirthYear = (birthYear: number) => new Date().getFullYear() - birthYear;
/** Lowest age a birth year can mean (birthday unknown). Same rule as the server's eligibility checks. */
export const minAgeFromBirthYear = (birthYear: number) => new Date().getFullYear() - birthYear - 1;
export const INTEREST_LABEL: Record<Interest, string> = {
  SPORTS: "Sports",
  MUSIC: "Music",
  GAMING: "Gaming",
  TECH: "Tech",
  STARTUPS: "Start-ups",
  LANGUAGES: "Languages",
  ART: "Art & design",
  OUTDOORS: "Outdoors",
  CAREER: "Career",
  SOCIAL: "Meeting people",
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** structured extra info from the server, e.g. the failing contrast pairs */
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    credentials: "include", // sends the HttpOnly session cookie
    headers: hasBody ? { "Content-Type": "application/json" } : undefined,
    body: hasBody ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? res.statusText, data.details);
  return data as T;
}
