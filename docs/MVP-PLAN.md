# CampusConnect – MVP-Plan

Grundlage: „CampusConnect MVP – Features, Technik & rechtliche Einordnung" (Dec 2026).

Ein Feature nach dem anderen. Jedes gilt erst als fertig, wenn Typecheck, Backend-Tests (inkl. Randfälle), Seed und ein Browser-Durchlauf funktionieren.

## Reihenfolge

| # | Feature | Warum an dieser Stelle |
|---|---|---|
| 1 | Onboarding + K-Nummer-Demo-Login | Liefert Alter, Sprachen, Einwilligungen, auf die Matching und Sichtbarkeit aufbauen |
| 2 | Professor-Status manuell + „Ort vorschlagen" (GPS nur auf Klick) | Rechtlich kritischstes Feature, direkt nach dem Datenmodell |
| 3 | Matching-Score (erklärbar, Opt-in, sensible Tags raus) | Braucht Onboarding (Sprachen, Alter) |
| 4 | DM-Sicherheit (melden, blockieren, Limits, Professoren-Sperre) | Pflicht, sobald Nutzer sich finden können |
| 5 | Event-Melden + Ablehnungsgrund | DSA-Pflicht bei veröffentlichten Inhalten |
| 6 | Karten-Datenschutz (Schwellwert 5, gerundete Werte, Check-in-Ablauf) | Verschärfung des Prototyps |
| 7 | Stundenplan-Import per iCal (Program, Einzeltermine) | Braucht `program` aus Feature 1 |
| 8 | Impressum, Datenschutzerklärung, Kontolöschung | Pflicht vor Livegang |
| 9 | Mandanten-Theme mit WCAG-AA-Kontrastprüfung | Zuletzt, betrifft nur Darstellung |

**Bewusst zurückgestellt** (brauchen externe Dienste oder Freigaben, nicht lokal testbar): Events per Mail (Inbound-Dienst, DKIM), weitere Event-Kanäle, echte WLAN-Auslastung, SAML/OIDC-SSO.

## Feature 1: Onboarding + K-Nummer-Demo-Login

**Datenmodell (User):** `birthYear Int?`, `program String?`, `languages Json` (Liste aus `{code, level}`), `matchingOptIn Boolean`, `termsAcceptedAt DateTime?`, `matchingConsentAt DateTime?`, `onboardedAt DateTime?`.

**Regeln (serverseitig mit zod geprüft):**
- Geburtsjahr statt Datum. Unter 16 wird abgelehnt.
- 16 und 17 Jahre: Matching ist erzwungen aus (`matchingOptIn` wird auf `false` gesetzt).
- Interessen nur aus der kuratierten Liste (`INTERESTS`). Keine Freitexte.
- Sprachen nur als ISO-639-Codes mit Niveau (A1–C2).
- Nutzungsbedingungen müssen akzeptiert werden (`termsAcceptedAt`).
- Matching-Einwilligung ist Opt-in, Standard aus.

**Backend-Entscheidung:** Die API erzwingt das Onboarding nicht. Nur das Web-Frontend führt Nutzer ohne `onboardedAt` durch den Flow. So bleibt die mobile App unberührt.

**K-Nummer-Login (Demo):** Eingabe einer K-Nummer. Sie wird gegen die fiktiven Personas (`uniId`) nachgeschlagen und bei Treffer wie der Mock-SSO-Login angemeldet. Gesperrt, sobald `ENABLE_MOCK_SSO` auf `false` steht.

**Seed:** Alle Personas außer der neuen Testperson `newStudent` gelten als onboarded.

## Ablaufregeln
- Kein Commit ohne Auftrag.
- Nach jeder Schemaänderung: `prisma db push`, Seed, Tests.
- Die Entscheidungen werden im Abschlussbericht genannt.
