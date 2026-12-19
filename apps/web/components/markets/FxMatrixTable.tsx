"use client";
import { Fragment } from "react";

import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { fmtDateTime, fmtNumber } from "@/lib/format";

import { useFxMatrix } from "./hooks";

function digitsFor(v: number) {
  const a = Math.abs(v);
  return a >= 100 ? 2 : a >= 1 ? 4 : 5;
}

/** Devisen-Kreuzmatrix: Zeile = Basiswährung, Spalte = Kurswährung (1 Basis = x Kurs). Fehlende Paare bleiben leer. */
export function FxMatrixTable() {
  const q = useFxMatrix();
  const d = q.data;
  let body;
  if (q.isLoading) body = <Loading rows={6} />;
  else if (q.error) body = <ErrorState error={q.error} retry={() => q.refetch()} />;
  else if (!d) body = null;
  else
    body = (
      <div className="space-y-2">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <caption className="sr-only">Devisen-Kreuzkurse: 1 Einheit der Zeilenwährung in Spaltenwährung</caption>
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="py-2 pr-3 text-left text-xs font-normal text-muted">
                  1 … =
                </th>
                {d.currencies.map((c) => (
                  <th key={c} scope="col" className="px-2 py-2 text-right text-xs font-medium text-muted">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.currencies.map((base, i) => (
                <tr key={base} className="border-b border-line last:border-0">
                  <th scope="row" className="py-1.5 pr-3 text-left text-xs font-medium text-fg">
                    {base}
                  </th>
                  {d.currencies.map((quote, j) => {
                    const v = d.matrix[i]?.[j] ?? null;
                    return (
                      <Fragment key={quote}>
                        <td className={`num px-2 py-1.5 text-right ${i === j ? "text-faint" : v === null ? "text-faint" : "text-fg"}`} title={v !== null && i !== j ? `1 ${base} = ${fmtNumber(v, digitsFor(v))} ${quote}` : undefined}>
                          {i === j ? "1" : v === null ? "–" : fmtNumber(v, digitsFor(v))}
                        </td>
                      </Fragment>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-faint">
          {d.note} Stand {fmtDateTime(d.as_of)}.
        </p>
      </div>
    );
  return <Panel title="Devisen-Kreuzmatrix">{body}</Panel>;
}
