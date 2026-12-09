import { type EventCategory, type Faculty, PrismaClient } from "@prisma/client";
import { addDays, setHours, setMinutes, startOfDay } from "date-fns";
import { redis } from "../src/db.js";
import { BUILDINGS, ONBOARDING_DEMO_KEY, PERSONAS } from "../src/personas.js";
import { recordProfessor } from "../src/presence.js";
import { computeMatchSuggestions } from "../src/matching-batch.js";

const prisma = new PrismaClient();
const today = startOfDay(new Date());
const at = (day: number, h: number) => setMinutes(setHours(addDays(today, day), Math.floor(h)), (h % 1) * 60);

// Seed-only students (cannot log in) so events have realistic attendee lists.
const CROWD = [
  "Sophie Becker", "Paul Hoffmann", "Mia Schäfer", "Elias Koch", "Hannah Richter", "Felix Klein",
  "Emma Wolf", "Noah Neumann", "Lea Schwarz", "Luis Zimmermann", "Marie Braun", "Ben Krüger",
  "Clara Hartmann", "Finn Lange", "Ida Werner", "Anton Krause", "Leni Meier", "Theo Lehmann",
];

// Seed-only clubs, each with its public channel (= the club's group) and the channel's topic colour.
const CLUB_TOPIC: Record<string, EventCategory> = { sports: "LEISURE", fs: "CLUB", startup: "CAREER", gaming: "LEISURE", lang: "LEISURE", music: "LEISURE" };
const CLUBS = {
  sports: "University Sports Club",
  fs: "Formula Student Team",
  startup: "Start-up Club",
  gaming: "Gaming Club",
  lang: "Language Café",
  music: "Music Collective",
};

// Demo students who opted into matching (adults only; under-18s can't opt in).
const MATCHING_DEMO: Record<string, { birthYear: number; program: string; languages: { code: string; level: string }[]; matchingOptIn: boolean; matchingConsentAt: Date }> = {
  student: { birthYear: 2004, program: "Mechanical Engineering B.Eng.", languages: [{ code: "de", level: "C1" }, { code: "en", level: "B2" }], matchingOptIn: true, matchingConsentAt: new Date() },
  student2: { birthYear: 2003, program: "Electrical Engineering B.Eng.", languages: [{ code: "de", level: "B2" }, { code: "fr", level: "B1" }], matchingOptIn: true, matchingConsentAt: new Date() },
  student3: { birthYear: 2005, program: "Computer Science B.Sc.", languages: [{ code: "en", level: "C1" }, { code: "de", level: "B2" }], matchingOptIn: true, matchingConsentAt: new Date() },
};

const INTERESTS_OF = {
  student: ["SPORTS", "TECH", "GAMING"],
  student2: ["MUSIC", "LANGUAGES", "SOCIAL"],
  student3: ["GAMING", "STARTUPS", "TECH"],
};

type Organiser = "council" | "office" | "club" | "prof" | "prof2" | "prof3" | keyof typeof CLUBS;
type Group = "council" | "news" | "film" | keyof typeof CLUBS | null;
type Seed = [day: number, from: number, to: number, building: string, title: string, description: string, by: Organiser,
  category: EventCategory, tags: string[], faculty: Faculty | null, group: Group, attendees: number, pending?: "PENDING"];

const EVENTS: Seed[] = [
  // today
  [0, 9, 11, "mensa", "First-Semester Breakfast", "Coffee, pretzels and survival tips for your first semester.", "council", "CLUB", ["SOCIAL"], "MECHANICAL", "council", 14],
  [0, 10, 12, "hauptgebaeude", "Maths 2 Tutorial", "Exercise sheet 6 – integration. Questions welcome in the group chat.", "council", "STUDY", [], "MECHANICAL", "council", 9],
  [0, 12.5, 13.5, "bibliothek", "Research Crash Course", "A great reading list in 60 minutes: databases, Zotero, inter-library loan.", "office", "TRAINING", ["CAREER"], null, "news", 6],
  [0, 14, 16, "bibliothek", "Thermodynamics Exam Prep", "Work through past exams together, with a Q&A at the end.", "prof", "STUDY", [], "MECHANICAL", null, 7],
  [0, 15, 17, "maschinenbau", "Formula Student Open Lab", "The team shows off this year's race car and is looking for new members.", "fs", "CLUB", ["TECH"], "MECHANICAL", "fs", 11],
  [0, 17, 19, "rundbau", "Semester Abroad Info Evening", "The International Office presents partner universities.", "office", "CAREER", ["LANGUAGES"], null, "news", 16],
  [0, 18, 20, "neubau", "Start-up Pitch Night", "Five student teams pitch their ideas – networking and drinks afterwards.", "startup", "CAREER", ["STARTUPS"], null, "startup", 12],
  [0, 19, 21, "campus3", "After-Work Barbecue", "Sausages, veggie skewers and music in the Campus III courtyard.", "sports", "LEISURE", ["SOCIAL", "OUTDOORS"], null, "sports", 8],
  // tomorrow
  [1, 8.5, 10, "neubau", "Time Management Workshop", "Pomodoro, weekly planning and how to survive exam season.", "office", "TRAINING", ["CAREER"], null, "news", 7],
  [1, 10, 12, "hochspannung", "High-Voltage Lab Tour", "Lightning in the lab: live demo with up to 400 kV.", "prof2", "STUDY", ["TECH"], "ELECTRICAL", null, 10],
  [1, 12, 14, "campus3", "Coffee & Careers", "Alumni talk about starting their careers over lunch.", "office", "CAREER", ["CAREER"], null, "news", 9],
  [1, 14, 17, "maschinenbau", "Intro to 3D Printing", "From CAD model to finished part. Max. 12 places.", "council", "TRAINING", ["TECH", "ART"], "MECHANICAL", "council", 12],
  [1, 16, 18, "hauptgebaeude", "Student Council Meeting", "Open meeting – every mechanical engineering student is welcome.", "council", "CLUB", ["SOCIAL"], "MECHANICAL", "council", 5],
  [1, 18, 22, "mensa", "Board Game Night", "Board games, pizza and new people.", "gaming", "LEISURE", ["GAMING", "SOCIAL"], null, "gaming", 15],
  // later this week
  [2, 9, 12, "neubau", "Business Model Canvas Sprint", "From idea to business model in three hours.", "startup", "TRAINING", ["STARTUPS"], "BUSINESS", "startup", 8],
  [2, 11, 12.5, "hauptgebaeude", "Student Finance Drop-in", "Personal advice on grants and student loans, no appointment needed.", "office", "CAREER", [], null, "news", 4],
  [2, 13, 15, "bibliothek", "Thesis Writing Workshop", "Structure, citations, timeline – with feedback on your outlines.", "office", "TRAINING", ["CAREER"], null, "news", 10],
  [2, 15, 17, "elektrotechnik", "Soldering Workshop", "Build a small LED board. All materials provided.", "prof2", "TRAINING", ["TECH"], "ELECTRICAL", null, 9],
  [2, 17, 18.5, "campus3", "University Sports: Volleyball", "Open training, all levels welcome.", "sports", "LEISURE", ["SPORTS"], null, "sports", 13],
  [2, 19, 22, "rundbau", "Movie Night: Hidden Figures", "The Film Club screens the movie in the Rundbau. Free entry.", "club", "LEISURE", ["ART", "SOCIAL"], null, "film", 18],
  [3, 10, 13, "itgebaeude", "Hackathon Kick-off", "Find a team, meet the challenges, borrow hardware.", "prof3", "STUDY", ["TECH", "STARTUPS"], "COMPUTER_SCIENCE", null, 17],
  [3, 12, 13, "neubau", "English Language Café", "Practise your English over coffee and cake.", "lang", "LEISURE", ["LANGUAGES", "SOCIAL"], null, "lang", 6],
  [3, 14, 16, "hauptgebaeude", "Free Headshot Day", "Free application photos from the Career Service.", "office", "CAREER", ["CAREER"], null, "news", 14],
  [3, 16, 18, "campus3", "Screen Printing Session", "Bring a T-shirt – we print the student council logo.", "council", "CLUB", ["ART"], "MECHANICAL", "council", 11],
  [3, 19, 22, "itgebaeude", "Retro Gaming Night", "N64, SNES and a kart racing tournament.", "gaming", "LEISURE", ["GAMING"], null, "gaming", 0, "PENDING"],
  [4, 9, 17, "rundbau", "Engineering Career Fair", "More than 40 companies from the region.", "office", "CAREER", ["CAREER"], null, "news", 18],
  [4, 13, 15, "hauptgebaeude", "Guest Lecture: AI in Manufacturing", "An industry speaker on machine learning on the shop floor.", "prof", "TRAINING", ["TECH"], "MECHANICAL", null, 13],
  [4, 18, 23, "mensa", "Semester Warm-up Party", "DJ, drinks and good vibes. 18+.", "music", "LEISURE", ["MUSIC", "SOCIAL"], null, "music", 18],
  [5, 10, 14, "campus3", "Campus Run", "5 km around Campus Ledward. Sign up by Thursday.", "sports", "LEISURE", ["SPORTS", "OUTDOORS"], null, "sports", 16],
  [5, 15, 17, "mensa", "Open Mic", "Bring your instrument or just your voice.", "music", "LEISURE", ["MUSIC"], null, "music", 9],
  [6, 14, 17, "mensa", "Repair Café", "Bring broken electronics and fix them together.", "council", "TRAINING", ["TECH"], "MECHANICAL", "council", 7],
  [6, 15, 16, "maschinenbau", "Formula Student Test Drive", "Spectators welcome, ear protection provided.", "fs", "CLUB", ["TECH", "OUTDOORS"], "MECHANICAL", "fs", 6],
  // past
  [-1, 10, 12, "itgebaeude", "Excel for Engineers", "Pivot tables and charts for lab reports.", "prof3", "TRAINING", ["TECH"], "COMPUTER_SCIENCE", null, 9],
  [-1, 16, 18, "bibliothek", "Sci-Fi Book Club", "This time: The Handmaid's Tale.", "lang", "LEISURE", ["ART"], null, "lang", 5],
  [-2, 14, 16, "neubau", "Founder Consultation", "Questions about start-up grants and funding programmes.", "startup", "CAREER", ["STARTUPS"], null, "startup", 3],
];

// Weekly timetable: [weekday, start, end, title, building, room, lecturer]
const SLOT = { a: ["08:15", "09:45"], b: ["10:00", "11:30"], c: ["12:15", "13:45"], d: ["14:00", "15:30"] } as const;
type CourseSeed = [weekday: number, slot: keyof typeof SLOT, title: string, building: string, room: string, lecturer?: "prof" | "prof2" | "prof3"];
const COURSES: Record<Faculty, CourseSeed[]> = {
  MECHANICAL: [
    [1, "a", "Mathematics 2", "hauptgebaeude", "H 1.01"], [1, "b", "Engineering Mechanics 2", "maschinenbau", "M 1.12", "prof"], [1, "d", "Thermodynamics", "rundbau", "Rundbau", "prof"],
    [2, "a", "Materials Science", "maschinenbau", "M 0.05"], [2, "b", "CAD Lab", "itgebaeude", "IT 2.03"], [2, "d", "Machine Elements", "hauptgebaeude", "H 2.04"],
    [3, "b", "Thermodynamics", "rundbau", "Rundbau", "prof"], [3, "c", "Mathematics 2 – Exercise", "hauptgebaeude", "H 1.01"],
    [4, "a", "Engineering Mechanics 2 – Exercise", "maschinenbau", "M 1.12", "prof"], [4, "b", "Fluid Mechanics", "rundbau", "Rundbau", "prof"], [4, "d", "Materials Lab", "maschinenbau", "M 0.05"],
    [5, "a", "Machine Elements", "hauptgebaeude", "H 2.04"], [5, "b", "Mathematics 2", "hauptgebaeude", "H 1.01"],
  ],
  ELECTRICAL: [
    [1, "a", "Circuit Theory", "elektrotechnik", "E 1.04", "prof2"], [2, "b", "Electronics", "elektrotechnik", "E 0.11", "prof2"], [2, "d", "High-Voltage Engineering", "hochspannung", "HV Lab", "prof2"],
    [3, "a", "Signals & Systems", "hauptgebaeude", "H 2.10"], [4, "b", "Electrical Machines", "elektrotechnik", "E 1.04", "prof2"], [5, "b", "Mathematics 2", "hauptgebaeude", "H 1.01"],
  ],
  COMPUTER_SCIENCE: [
    [1, "b", "Programming 2", "itgebaeude", "IT 1.01", "prof3"], [2, "a", "Databases", "neubau", "N 0.03", "prof3"], [3, "b", "Software Engineering", "campus3", "C 2.15"],
    [3, "d", "Algorithms", "neubau", "N 1.02", "prof3"], [4, "c", "Computer Networks", "itgebaeude", "IT 1.01"], [5, "a", "Web Development Lab", "campus3", "C 0.07", "prof3"],
  ],
  BUSINESS: [[2, "c", "Business Administration", "campus3", "C 1.01"], [4, "a", "Accounting", "neubau", "N 0.03"]],
};

async function main() {
  // Idempotent: wipe in dependency order, then recreate.
  await prisma.deletedIdentity.deleteMany();
  await prisma.message.deleteMany();
  await prisma.chatMember.deleteMany();
  await prisma.eventAttendee.deleteMany();
  await prisma.event.deleteMany();
  await prisma.chatRoom.deleteMany();
  await prisma.course.deleteMany();
  await prisma.building.deleteMany();

  await prisma.building.createMany({ data: BUILDINGS });

  const upsert = (data: { uniId: string; fullName: string; role: "STUDENT" | "CLUB"; faculty?: Faculty | null }) =>
    prisma.user.upsert({ where: { uniId: data.uniId }, update: data, create: data });
  // Seed personas count as onboarded, except the onboarding demo account, which starts fresh on every reseed.
  const fresh = { birthYear: null, program: null, languages: [], matchingOptIn: false, matchingConsentAt: null, termsAcceptedAt: null, onboardedAt: null };
  const u = Object.fromEntries(
    await Promise.all(
      Object.entries(PERSONAS).map(async ([key, p]) => {
        const state = key === ONBOARDING_DEMO_KEY ? { ...fresh, interests: [] } : { onboardedAt: new Date(), termsAcceptedAt: new Date(), ...MATCHING_DEMO[key] };
        const data = { ...p, ...state };
        return [key, await prisma.user.upsert({ where: { uniId: p.uniId }, update: data, create: data })];
      }),
    ),
  );
  for (const [key, interests] of Object.entries(INTERESTS_OF)) await prisma.user.update({ where: { id: u[key].id }, data: { interests } });
  const crowd = await Promise.all(CROWD.map((fullName, i) => upsert({ uniId: `s1001${String(i).padStart(2, "0")}`, fullName, role: "STUDENT", faculty: "MECHANICAL" })));
  const SAMPLE = ["SPORTS", "MUSIC", "GAMING", "TECH", "SOCIAL"];
  for (const [i, c] of crowd.entries()) await prisma.user.update({ where: { id: c.id }, data: { interests: [SAMPLE[i % 5], SAMPLE[(i + 2) % 5]] } });
  const clubs = Object.fromEntries(
    await Promise.all(Object.entries(CLUBS).map(async ([key, fullName], i) => [key, await upsert({ uniId: `c2001${String(i).padStart(2, "0")}`, fullName, role: "CLUB" })])),
  );
  const organiser = { ...u, ...clubs };

  // Public channels = the groups behind events. Max is in the council's and the Formula Student group.
  const channel = (name: string, category: EventCategory, ownerId: string, memberIds: string[], welcome: string) =>
    prisma.chatRoom.create({
      data: {
        name,
        category,
        type: "PUBLIC_CLUB",
        createdById: ownerId,
        members: { create: [...new Set([ownerId, ...memberIds])].map((userId) => ({ userId })) },
        messages: { create: [{ senderId: ownerId, body: welcome }] },
      },
    });
  const groups: Record<string, { id: string }> = {
    council: await channel("Fachschaft Maschinenbau", "STUDY", u.council.id, [u.student.id, u.student2.id], "Welcome to the student council channel!"),
    news: await channel("Campus News", "CAREER", u.office.id, [], "The university office posts news here."),
    film: await channel("Campus Film Club", "LEISURE", u.club.id, [u.student2.id], "Next screening: Hidden Figures!"),
  };
  for (const [key, name] of Object.entries(CLUBS)) {
    const members = key === "fs" ? [u.student.id] : key === "music" ? [u.student2.id] : [];
    groups[key] = await channel(name, CLUB_TOPIC[key], clubs[key].id, members, `Welcome to the ${name}!`);
  }
  await prisma.chatRoom.create({
    data: {
      name: "Thermo Crew",
      category: "STUDY",
      type: "PRIVATE_GROUP",
      createdById: u.student.id,
      members: { create: [{ userId: u.student.id }, { userId: u.student2.id }] },
      messages: { create: [{ senderId: u.student2.id, body: "Shall we meet in the library at 2 pm?" }] },
    },
  });

  const pool = [u.student2, u.student3, ...crowd];
  for (const [i, [day, from, to, buildingId, title, description, by, category, tags, faculty, group, n, pending]] of EVENTS.entries()) {
    const going = pending ? [] : pool.slice(i % 5, (i % 5) + n);
    if (i % 4 === 1 && !pending) going.push(u.student);
    await prisma.event.create({
      data: {
        title, description, buildingId, category, tags, faculty,
        startTime: at(day, from),
        endTime: at(day, to),
        status: pending ?? "APPROVED",
        createdById: organiser[by].id,
        groupId: group ? groups[group].id : null,
        attendees: { create: going.map((p) => ({ userId: p.id })) },
      },
    });
  }

  for (const [faculty, list] of Object.entries(COURSES) as [Faculty, CourseSeed[]][]) {
    await prisma.course.createMany({
      data: list.map(([weekday, slot, title, buildingId, room, lecturer]) => ({
        faculty, weekday, title, buildingId, room, start: SLOT[slot][0], end: SLOT[slot][1], lecturerId: lecturer ? u[lecturer].id : null,
      })),
    });
  }

  // Demo: three professors visible on the map for 8 h (real ones expire 2 min after their last heartbeat).
  // Demo statuses are published explicitly, like a professor would; they expire after 4 hours.
  await recordProfessor(redis, u.prof.id, { buildingId: "hauptgebaeude", status: "OPEN", visibility: "ALL", locationNote: "Office 2.14" }, 240);
  await recordProfessor(redis, u.prof2.id, { buildingId: "elektrotechnik", status: "MESSAGE", visibility: "ALL", locationNote: null }, 240);
  await recordProfessor(redis, u.prof3.id, { buildingId: "campus3", status: "BUSY", visibility: "PROFESSORS", locationNote: null }, 240);

  // Matching suggestions for the demo students (the nightly batch, run once so the demo has data).
  const matching = await computeMatchSuggestions(prisma);
  console.log(`Matching: ${matching.pairs} suggested pairs among ${matching.eligible} students.`);

  const courses = Object.values(COURSES).flat().length;
  console.log(`Seed done: ${BUILDINGS.length} buildings, ${EVENTS.length} events, ${courses} courses, ${Object.keys(groups).length} groups.`);
}

main().finally(() => Promise.all([prisma.$disconnect(), redis.quit()]));
