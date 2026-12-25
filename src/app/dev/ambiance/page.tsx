import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AmbianceDemo from "@/components/dev/AmbianceDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · ambiance",
  robots: { index: false },
};

/** Example sounds and small signs of life in the office, to judge. Development only. */
export default function AmbiancePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <AmbianceDemo />;
}
