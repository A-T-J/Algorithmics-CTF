import type { Metadata } from "next";
import { notFound } from "next/navigation";
import HeistDemo from "@/components/dev/HeistDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · dev demo",
  robots: { index: false },
};

/** Interactive example of the CTF plan. Development only. */
export default function HeistDemoPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <HeistDemo />;
}
