import type { Metadata } from "next";
import TeamsDemo from "@/components/dev/TeamsDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · teams",
  robots: { index: false },
};

/** The team step of /join with made-up teams. */
export default function TeamsPage() {
  return <TeamsDemo />;
}
