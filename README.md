# CampusConnect

A campus app for THWS Schweinfurt. Students see their timetable, get event recommendations based on their faculty and interests, find classmates with the same studies or hobbies on a live campus map, and chat in clubs, groups and direct messages. Professors can show where they are and whether they are open to questions.

The app runs locally on your own machine: a database and a cache in Docker, an API server and a web frontend. Setup takes about 10 minutes, most of it downloads.

---

## 1. What you need

Install these first. All are free.

| Tool | Version | Download |
|---|---|---|
| **Node.js** | 20.9 or newer (LTS recommended) | https://nodejs.org |
| **Docker Desktop** | any recent version | https://www.docker.com/products/docker-desktop |
| **Git** | any | https://git-scm.com (or download the repository as a ZIP) |

Check that everything is installed by opening a terminal (Windows: *PowerShell*, macOS: *Terminal*) and running:

```bash
node -v        # should print v20.9.0 or higher
docker -v      # should print a version
```

**Start Docker Desktop** and wait until it says it is running before you continue.

The app needs the ports **3000**, **4000**, **5432** and **6379** to be free. See [Troubleshooting](#5-troubleshooting) if one of them is taken.

---

## 2. Get the code

```bash
git clone <repository-url> campusconnect
cd campusconnect
```

(Or unzip the downloaded archive and open a terminal in that folder.)

---

## 3. Start the app

### Option A — Windows, one click

Double-click **`start.cmd`** in the project folder.

It starts the database, installs everything, fills in the demo data on the first run, opens two windows (backend and frontend) and finally opens http://localhost:3000 in your browser. The first start takes a few minutes. Closing the two server windows stops the app.

### Option B — any system (Windows, macOS, Linux), step by step

Run these commands from the project folder. Keep the terminals open while you use the app.

**Step 1: Start the database and cache** (PostgreSQL and Redis in Docker)

```bash
docker compose up -d
```

**Step 2: Set up and start the backend** (API on port 4000)

```bash
cd backend
cp .env.example .env
npm install
npx prisma db push
npx prisma db seed
npm run dev
```

You should see log lines containing `Server listening at http://127.0.0.1:4000`. Leave this terminal running.

> `npx prisma db push` creates the database tables, `npx prisma db seed` fills them with demo data (buildings, events, courses, clubs, chats and demo accounts).

**Step 3: Set up and start the frontend** (website on port 3000) — in a **second terminal**, from the project folder:

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

**Step 4: Open http://localhost:3000**

The very first page load takes 10–20 seconds while the site compiles. After that it is fast.

> **Windows PowerShell:** `cp` works as shown. In the classic *Command Prompt* use `copy` instead of `cp`.

**Optional: mobile web app** (installable PWA on port 3001, its own folder, independent of the website) — in a **third terminal**, from the project folder:

```bash
cd mobile
cp .env.example .env.local
npm install
npm run dev
```

Then open http://localhost:3001 (best viewed with your browser's phone view). The backend allows it through `MOBILE_ORIGIN` in `backend/.env` (default `http://localhost:3001`).

---

## 4. Try it out

There is no real university login in this demo. On the start page, click a person to sign in as them:

| Account | Role | What to try |
|---|---|---|
| **Max Mustermann** | Student, Mechanical Engineering | Your timetable, recommended events, map bubbles, sign up for events, join groups |
| **Prof. Dr. Anna Berger** | Professor | Switch on *Show me on the map* and pick a status |
| **Fachschaft Maschinenbau** | Student council | Create events (live immediately) |
| **Campus Film Club** | Club | Create events (they need approval) |
| **University Office** | Staff | Approve or reject club events (*Moderation*) |

More demo accounts (Lena Schmidt, Jonas Weber, two more professors) are listed below the cards. Sign out with the arrow button in the top right corner.

**A short tour as Max Mustermann**

1. **Left tile:** the top half is today's timetable. Below it, *Recommended for you* suggests events based on your faculty, your interests (click *Interests* to change them) and the groups you joined. *Sign up* turns into a green *Going*.
2. **Hover** over any event or class on the left: its building lights up on the map, everything else dims.
3. **Map:** switch between *Campus Ignaz-Schön* and *Campus Ledward* (the map glides between them). Orange buildings have events today. The coloured bubbles under each building show how many people there share your faculty (blue) or one of your hobbies (one colour per hobby; change the colours under *Interests → Map colours*). You never see total head counts, and nothing is shown below 3 people.
4. **Professors** appear as initials with a coloured ring: red = do not disturb, yellow = message me, green = come sit with me. Click a building to see who is there, the day's timeline, and a *Message* button.
5. **Click an event** for details, attendees and a map excerpt.
6. **Chats** (bottom left): the dot in front of each chat shows its topic in the same colour code as events.
7. **Connect** (bottom right): the GPS simulator lets you pretend to be in another building.

**Event colours:** blue = study, red = leisure, green = training, yellow = club, purple = career.

**Reset the demo data** at any time (this deletes everything created during the demo):

```bash
cd backend
npx prisma db seed
```

**Demo crowd:** to make the map look busy, every building pretends to have 50–100 students in it. This is controlled by `DEMO_CROWD="true"` in `backend/.env`. Set it to `"false"` to see only real users.

---

## 5. Troubleshooting

**"Backend not reachable" on the login page**
The backend (step 2) is not running or crashed. Check its terminal for errors and run `npm run dev` in `backend/` again.

**`docker compose up -d` fails / "Cannot connect to the Docker daemon"**
Docker Desktop is not running. Start it, wait until it is ready, then try again.

**Port already in use (5432 or 6379)**
Another PostgreSQL or Redis is already running on your machine. Stop it, or change the left-hand port in `docker-compose.yml` (for example `"5433:5432"`) and the same port in `DATABASE_URL` / `REDIS_URL` in `backend/.env`.

**Port 3000 or 4000 already in use**
Another program uses it. Close it, or stop an older copy of this app that is still running.

**`EPERM: operation not permitted ... query_engine` (Windows)**
Prisma cannot replace its engine file while the backend is running. Stop the backend (Ctrl + C in its terminal), run the Prisma command again, then restart the backend.

**Errors after pulling new code** (e.g. HTTP 500 in the browser)
The database schema may have changed. Stop the backend, then in `backend/` run `npx prisma db push` and `npx prisma db seed`, and start it again with `npm run dev`.

**Start completely fresh**

```bash
docker compose down -v     # deletes the database volume
docker compose up -d
cd backend && npx prisma db push && npx prisma db seed
```

---

## 6. For developers

| Folder | Stack |
|---|---|
| `backend/` | Fastify, Socket.IO, Prisma (PostgreSQL), Redis, Zod, JWT in an HttpOnly cookie |
| `frontend/` | Next.js (App Router), Tailwind CSS, Radix UI, TanStack Query, Zustand, Turf |

- **Tests** (need Docker running and seeded data): `cd backend && npm test`
- **Type checks:** `npm run typecheck` in `backend/` or `frontend/`
- **Privacy by design:** the browser decides locally which building you are in and sends only the building id, never coordinates. The server only reveals counts of people who share your faculty or interests, and only from 3 people up.
- **Configuration:** `backend/.env` (database, Redis, `JWT_SECRET`, `DEMO_CROWD`) and `frontend/.env.local` (`NEXT_PUBLIC_API_URL`). For anything beyond a local demo, replace `JWT_SECRET` with a long random string.
- **Deployment:** the frontend can run on Vercel (root directory `frontend`, env `NEXT_PUBLIC_API_URL`). The backend needs long-lived WebSocket connections, so it belongs on a container host (e.g. Railway, Render, Fly.io) with PostgreSQL and Redis, with `NODE_ENV=production` and `FRONTEND_ORIGIN=<frontend URL>`.
