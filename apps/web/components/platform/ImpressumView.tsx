"use client";
/**
 * Impressum als ausfüllbare Vorlage: Inhalte kommen ausschließlich aus den Einstellungen (Schlüssel `legal`,
 * öffentlich lesbar über GET /v1/auth/legal). Es wird nichts erfunden – leere Felder bleiben als Lücke sichtbar.
 */
import { ErrorState, Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { LegalInfo } from "@/lib/types/platform";

function Gap({ label }: { label: string }) {
  return <span className="italic text-faint">[{label} – noch nicht hinterlegt]</span>;
}

export function ImpressumView() {
  const q = useApi<LegalInfo>("/v1/auth/legal");
  if (q.isPending) return <Loading rows={4} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const empty = !d.operator_name && !d.address && !d.email;
  return (
    <article>
      <h1>Impressum</h1>
      {empty ? (
        <p className="rounded border border-warn/40 bg-warn-soft px-3 py-2">
          Die Betreiberangaben sind noch nicht ausgefüllt. Der Betreiber trägt sie unter Einstellungen › Persönliches ›
          Impressum ein. Bis dahin wird hier bewusst nichts angezeigt, was nicht hinterlegt ist.
        </p>
      ) : null}

      <h2>Betreiber</h2>
      <p className="whitespace-pre-line">
        {d.operator_name || <Gap label="Name" />}
        <br />
        {d.address || <Gap label="Anschrift" />}
      </p>

      <h2>Kontakt</h2>
      <p>
        E-Mail: {d.email ? <a className="text-accent hover:underline" href={`mailto:${d.email}`}>{d.email}</a> : <Gap label="E-Mail" />}
        {d.phone ? (
          <>
            <br />
            Telefon: {d.phone}
          </>
        ) : null}
      </p>

      {d.responsible ? (
        <>
          <h2>Inhaltlich verantwortlich</h2>
          <p className="whitespace-pre-line">{d.responsible}</p>
        </>
      ) : null}

      {d.note ? (
        <>
          <h2>Hinweise</h2>
          <p className="whitespace-pre-line">{d.note}</p>
        </>
      ) : null}

      <h2>Art des Angebots</h2>
      <p>
        Market Intelligence ist ein privates, zugangsgeschütztes Analysewerkzeug für einen einzelnen Eigentümer. Es
        richtet sich nicht an die Öffentlichkeit, bietet keine Registrierung an und erbringt keine Anlageberatung,
        Anlagevermittlung oder sonstige Finanzdienstleistung.
      </p>
      <p className="text-xs text-faint">
        Ob und in welchem Umfang eine Impressumspflicht besteht (z. B. nach § 5 Digitale-Dienste-Gesetz bei
        geschäftsmäßigen, öffentlich zugänglichen Angeboten), hängt vom konkreten Betrieb ab und ist vom Betreiber
        selbst zu prüfen.
      </p>
    </article>
  );
}
