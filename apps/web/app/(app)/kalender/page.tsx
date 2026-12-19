import type { Metadata } from "next";

import { CalendarView } from "@/components/macro/CalendarView";

export const metadata: Metadata = { title: "Kalender" };

export default function CalendarPage() {
  return <CalendarView />;
}
