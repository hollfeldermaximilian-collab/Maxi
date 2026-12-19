"use client";
import { Component, type ReactNode } from "react";

import { ErrorState } from "@/components/ui/States";

/** Fehlergrenze je Modul: ein defektes Modul bricht die Übersicht nicht. */
export class ModuleBoundary extends Component<{ children: ReactNode; title: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return <ErrorState error={new Error(`Modul „${this.props.title}“ konnte nicht dargestellt werden.`)} retry={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}
