import type { Metadata } from "next";
import HeistDemo from "@/components/dev/HeistDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · dev demo",
  robots: { index: false },
};

/** Interactive example of the CTF plan. */
export default function HeistDemoPage() {
  return <HeistDemo />;
}
