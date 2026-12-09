# CampusConnect – Gesamtübersicht der umgesetzten Features

Stand: 9. Dezember 2026. Grundlage: „CampusConnect MVP – Features, Technik & rechtliche Einordnung“. Alle Features sind im Backend mit Tests abgedeckt (93 Tests, `npm test` in `backend/`).

| # | Feature | Was es tut | Wo man es findet |
|---|---|---|---|
| 1 | Onboarding + K-Nummer-Demo-Login | Vier Schritte: Basisdaten (Geburtsjahr, Studiengang), Interessen, Sprachen (A1–C2), Datenschutz (Nutzungsbedingungen Pflicht, Matching-Opt-in aus). Unter 16 keine Anmeldung, unter 18 kein Matching. | Login-Screen (K-Nummer `k100901`) → Onboarding |
| 2 | Professor-Status | Manuell veröffentlichter Status (rot/gelb/grün), Gebäude, optionale Notiz, Sichtbarkeit (alle / nur Professoren), Ablauf nach 30 min bis 4 h. „Ort vorschlagen“ liest den Standort nur auf Klick. | Connect-Panel (Professor) |
| 3 | Matching | Erklärbarer Score aus gemeinsamen Interessen, Sprachen, Veranstaltungen (IDF-gewichtet) und Alter. Nur bei Opt-in, nur Studierende ab 18, sensible Veranstaltungen fließen nicht ein. Begründung wird angezeigt, Nachricht oder Ausblenden möglich. | Connect-Panel (Student) → Vorschläge |
| 4 | DM-Sicherheit | Blockieren (in beide Richtungen), Melden einer Nachricht mit Kopie, eigene Nachrichten löschen, Limits (20 Nachrichten/min, 10 neue DMs/h), Alter 18 für DMs, Professor-Einstellung „Direktnachrichten“ (alle / nur bei Grün / niemand). | Chat-Kopf (Blockieren), Nachricht (Melden, Löschen), Chat-Seitenleiste „Blocked“ (entsperren), Connect-Panel (Professor: „Direct messages“) und Büro-Moderation „Reported messages“ |
| 5 | Event-Melden + Ablehnungsgrund | Ablehnung durch das Büro nur mit Grund (Erklärung bei „Sonstiges“), der Veranstalter sieht ihn. Jeder kann ein genehmigtes Event melden (einmal pro Person). Büro verwirft Meldung oder entfernt Event mit Grund. | Event-Dialog („Report this event“), Moderation (Büro), Kalender „My reports“ (eigene Meldungen mit Ergebnis) |
| 6 | Karten-Datenschutz | Anzeige erst ab 5 Personen, gerundet auf 5er-Schritte. Anwesenheit nur nach ausdrücklichem Check-in, höchstens 2 h, Verlängerung nur durch erneuten Check-in. Demo-Zahlen sind als „simuliert“ gekennzeichnet. | Karte, Gebäude-Dialog, Hinweis bei Ablauf |
| 7 | Stundenplan-Import (iCal) | Studierende laden eine .ics-Datei hoch. Vorab-Prüfung zeigt neue, geänderte, entfernte Termine. Erneuter Import aktualisiert über UID. Wiederholungen, Ganztags- und abgesagte Termine werden übersprungen und gemeldet. Zeitzonen: UTC und Europe/Berlin. | Kalender-Kopf → „Timetable“ |
| 8 | Impressum, Datenschutz, Kontolöschung | Seiten `/impressum` und `/datenschutz` (Platzhalter für Betreiberangaben). Kontolöschung entfernt persönliche Daten sofort; Konto bleibt anonymisiert, eigene Veranstaltungen bleiben. | Footer des Dashboards, Login-Screen, „Delete account“ |
| 9 | Mandanten-Theme mit WCAG-AA-Prüfung | Acht Farben, die nur gespeichert werden, wenn Textpaare 4,5:1 und die Primärfarbe 3:1 erreichen. Frontend setzt die Werte als CSS-Variablen. | Büro → Schaltfläche „Appearance“ unter „Moderation“ |

## Bewusst nicht umgesetzt oder zurückgestellt
- Events per Mail, weitere Event-Kanäle, echte WLAN-Auslastung, SAML/OIDC-SSO (brauchen externe Dienste).
- Wiederholungsregeln (RRULE) im Stundenplan.
- Automatischer Nachtlauf für das Matching (`npm run matching:batch` muss manuell oder per Cron laufen).
- Datenexport vor der Löschung.
- Rechtstexte: Betreiberangaben und Aufsichtsbehörde sind Platzhalter, eine rechtliche Prüfung ist nötig.

## Betrieb
- Redis läuft auf Host-Port 6380 (Port 6379 ist unter Windows blockiert).
- `JWT_SECRET` in `backend/.env` ist ein Platzhalter und muss vor dem Livegang geändert werden.
- Nach jeder Schemaänderung: `npx prisma db push`, dann `npx prisma db seed`.
