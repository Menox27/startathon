import Link from "next/link";

export const metadata = { title: "Impressum · CampusConnect" };

/** Imprint. Operator details are placeholders in brackets: fill them in before going live. */
export default function Impressum() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-5 py-10 text-[15px] leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Impressum</h1>
      <section className="space-y-1">
        <h2 className="font-semibold">Anbieter</h2>
        <p>[Name der verantwortlichen Stelle]</p>
        <p>[Straße und Hausnummer]</p>
        <p>[PLZ und Ort]</p>
        <p>E-Mail: [Kontaktadresse]</p>
        <p>Vertreten durch: [Name der Leitung]</p>
      </section>
      <section className="space-y-1">
        <h2 className="font-semibold">Verantwortlich für den Inhalt</h2>
        <p>[Name und Anschrift nach § 18 Abs. 2 MStV]</p>
      </section>
      <section className="space-y-1">
        <h2 className="font-semibold">Haftung für Inhalte</h2>
        <p>
          Inhalte, die Nutzerinnen und Nutzer veröffentlichen (Veranstaltungen, Nachrichten, Profile), stammen von diesen. Wir prüfen sie nach Hinweisen und entfernen
          rechtswidrige Inhalte. Meldungen sind über die Melde-Funktion an Veranstaltungen und Nachrichten möglich.
        </p>
      </section>
      <p className="pt-4 text-sm">
        <Link className="underline" href="/datenschutz">Datenschutzerklärung</Link> · <Link className="underline" href="/">Zur Startseite</Link>
      </p>
    </main>
  );
}
