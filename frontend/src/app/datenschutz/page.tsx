import Link from "next/link";

export const metadata = { title: "Datenschutz · CampusConnect" };

/**
 * Privacy notice. Operator details and hosting providers are placeholders in brackets. The text describes what the
 * app does; it must be checked by a data protection officer before it goes live.
 */
export default function Datenschutz() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-5 py-10 text-[15px] leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Datenschutzerklärung</h1>

      <section className="space-y-2">
        <h2 className="font-semibold">1. Verantwortliche Stelle</h2>
        <p>[Name, Anschrift und Kontakt der verantwortlichen Stelle] – Datenschutzbeauftragte: [Name und Kontakt]</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">2. Anmeldung</h2>
        <p>
          Die Anmeldung erfolgt über die Hochschul-Anmeldung (Single Sign-on). Für die Demo gibt es eine Anmeldung mit fiktiven Konten; diese verarbeiten keine echten
          Daten. Beim Anmelden wird ein Sitzungs-Cookie gesetzt, das nach 8 Stunden abläuft und beim Abmelden sofort widerrufen wird.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">3. Welche Daten verarbeiten wir, wofür und auf welcher Grundlage</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Name, Hochschul-Kennung, Fakultät: Kontoführung (Art. 6 Abs. 1 lit. b DSGVO).</li>
          <li>Geburtsjahr, Studiengang, Sprachen, Interessen: Profil und Empfehlungen (Art. 6 Abs. 1 lit. b DSGVO). Das Geburtsjahr wird nur für die Altersprüfung genutzt.</li>
          <li>Abgleich von Interessen für Vorschläge (Matching): nur mit deiner ausdrücklichen Einwilligung, die du jederzeit widerrufen kannst (Art. 6 Abs. 1 lit. a DSGVO). Unter 18 ist Matching ausgeschlossen.</li>
          <li>Anwesenheit auf dem Campus: nur nach einem ausdrücklichen Check-in, zwei Stunden lang, nur als Gebäude-Kennung, anonym ab 5 Personen und gerundet (Art. 6 Abs. 1 lit. a DSGVO). Koordinaten werden nicht gespeichert.</li>
          <li>Stundenplan-Import: nur für dich sichtbar, du lädst die Datei selbst hoch (Art. 6 Abs. 1 lit. b DSGVO).</li>
          <li>Nachrichten, Gruppen, Veranstaltungen und Meldungen: Bereitstellung der Funktionen und Schutz vor Missbrauch (Art. 6 Abs. 1 lit. b und f DSGVO).</li>
        </ul>
        <p>Angaben zu Religion, politischer Meinung oder Gesundheit werden nicht erhoben und nicht für Vorschläge genutzt.</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">4. Speicherdauer</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Anwesenheit: 120 Sekunden ohne Aktualisierung, Check-in: höchstens 2 Stunden.</li>
          <li>Professoren-Status: höchstens 4 Stunden, danach wird er gelöscht.</li>
          <li>Konto: bis zur Löschung durch dich. Nach der Löschung werden Name, Kennung, Profil, Nachrichten, Stundenplan und Teilnahmen sofort entfernt.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">5. Empfänger</h2>
        <p>Hosting und Betrieb: [Anbieter und Standort]. Mit allen Dienstleistern bestehen Verträge zur Auftragsverarbeitung (Art. 28 DSGVO).</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">6. Deine Rechte</h2>
        <p>
          Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO). Eine Einwilligung kannst du
          jederzeit widerrufen. Dein Konto kannst du im Dashboard unter „Konto löschen“ entfernen.
        </p>
        <p>
          Beschwerden kannst du bei der Aufsichtsbehörde einreichen: [zuständige Aufsichtsbehörde, Anschrift].
        </p>
      </section>

      <p className="pt-4 text-sm">
        <Link className="underline" href="/impressum">Impressum</Link> · <Link className="underline" href="/">Zur Startseite</Link>
      </p>
    </main>
  );
}
