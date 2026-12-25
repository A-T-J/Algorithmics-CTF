import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PrologueDemo from "@/components/dev/PrologueDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · prologue",
  robots: { index: false },
};

/** The prologue, from the happy office to the first room. Development only. */
export default function ProloguePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <PrologueDemo />;
}
