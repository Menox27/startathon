import type { Faculty, Role } from "@prisma/client";

/** What the (mock) university IdP asserts about a person. Shared by mock SSO and seed. */
export type SsoProfile = { uniId: string; fullName: string; role: Role; faculty: Faculty | null };

export const PERSONAS = {
  student: { uniId: "s100001", fullName: "Max Mustermann", role: "STUDENT", faculty: "MECHANICAL" },
  prof: { uniId: "p400001", fullName: "Prof. Dr. Anna Berger", role: "PROFESSOR", faculty: "MECHANICAL" },
  council: { uniId: "c200001", fullName: "Fachschaft Maschinenbau", role: "COUNCIL", faculty: "MECHANICAL" },
  club: { uniId: "c200002", fullName: "Campus Film Club", role: "CLUB", faculty: null },
  office: { uniId: "o300001", fullName: "University Office", role: "OFFICE", faculty: null },
  // Extra accounts so DMs, invites and the k-anonymity threshold (>= 3) can be demoed.
  student2: { uniId: "s100002", fullName: "Lena Schmidt", role: "STUDENT", faculty: "ELECTRICAL" },
  student3: { uniId: "s100003", fullName: "Jonas Weber", role: "STUDENT", faculty: "COMPUTER_SCIENCE" },
  prof2: { uniId: "p400002", fullName: "Prof. Dr. Thomas Keller", role: "PROFESSOR", faculty: "ELECTRICAL" },
  prof3: { uniId: "p400003", fullName: "Prof. Dr. Miriam Yilmaz", role: "PROFESSOR", faculty: "COMPUTER_SCIENCE" },
  // Fresh account for the onboarding demo: log in with its K-number and the wizard starts.
  newStudent: { uniId: "k100901", fullName: "Tim Testfall", role: "STUDENT", faculty: "ELECTRICAL" },
} as const satisfies Record<string, SsoProfile>;

/** Personas that must go through onboarding on their first login. Seed-only accounts are already onboarded. */
export const ONBOARDING_DEMO_KEY = "newStudent";

/** Language codes (ISO 639-1) and CEFR levels offered in onboarding. Curated on purpose. */
export const LANGUAGE_CODES = ["de", "en", "fr", "es", "it", "pl", "tr", "ru", "zh", "ar"] as const;
export const LANGUAGE_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

export type PersonaKey = keyof typeof PERSONAS;

/** Interest tags students can pick; events carry the same tags. */
export const INTERESTS = ["SPORTS", "MUSIC", "GAMING", "TECH", "STARTUPS", "LANGUAGES", "ART", "OUTDOORS", "CAREER", "SOCIAL"] as const;

// THWS Schweinfurt. Ids match the map shapes in frontend/src/lib/campus.ts.
export const BUILDINGS = [
  // Campus Ignaz-Schön
  { id: "itgebaeude", name: "IT Building", description: "Data centre & IT service desk" },
  { id: "hauptgebaeude", name: "Main Building", description: "Lecture halls, student services & university office" },
  { id: "hochspannung", name: "High-Voltage Building", description: "High-voltage laboratory" },
  { id: "elektrotechnik", name: "Faculty of Electrical Engineering", description: "Electrical engineering labs & seminar rooms" },
  { id: "maschinenbau", name: "Faculty of Mechanical Engineering", description: "Mechanical engineering workshops & labs" },
  { id: "bibliothek", name: "Library", description: "Reading rooms & group study rooms" },
  { id: "mensa", name: "Cafeteria", description: "Lunch 11:00–14:00" },
  { id: "rundbau", name: "Rundbau", description: "Large lecture hall" },
  // Campus Ledward
  { id: "neubau", name: "New Building", description: "Seminar rooms, Campus Ledward" },
  { id: "campus3", name: "Campus III", description: "Main building, Campus Ledward" },
];
