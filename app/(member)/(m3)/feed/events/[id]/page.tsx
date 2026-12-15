import type { Metadata } from "next";
import { EventPage } from "@/components/events/event-page";

export const metadata: Metadata = { title: "Event · Inhouse" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EventPage id={id} />;
}
