"use client";
import type { ReactNode } from "react";

import { Disclaimer } from "@/components/ui/Disclaimer";
import { SourceSummary } from "@/components/ui/SourceSummary";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { fmtDateTime } from "@/lib/format";

import { AssetTable } from "./AssetTable";
import { useAssets } from "./hooks";

type Variant = "default" | "commodity" | "crypto" | "rates";

export function AssetSection({ assetClass, title, variant = "default", footer }: { assetClass: string; title: string; variant?: Variant; footer?: ReactNode }) {
  const q = useAssets(assetClass);
  return (
    <Panel
      title={title}
      footer={
        q.data?.items.length || footer ? (
          <div className="space-y-2">
            {q.data?.items.length ? <SourceSummary items={q.data.items.map((r) => r.freshness)} /> : null}
            {footer}
          </div>
        ) : null
      }
      actions={q.data ? <span className="text-xs text-faint">Stand {fmtDateTime(q.data.as_of)}</span> : null}>
      {q.isLoading ? (
        <Loading rows={8} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : q.data ? (
        <AssetTable data={q.data} variant={variant} caption={title} />
      ) : null}
    </Panel>
  );
}

/** Rahmen für die Anlageklassen-Seiten (ETFs/Fonds, Krypto, Rohstoffe, Devisen & Anleihen). */
export function AssetClassView({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="space-y-8">
      <PageHeader title={title} subtitle={subtitle} />
      {children}
      <Disclaimer />
    </div>
  );
}
