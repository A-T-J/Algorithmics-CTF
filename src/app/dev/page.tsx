import type { Metadata } from "next";
import KeyBar from "@/components/crt/KeyBar";
import Menu from "@/components/crt/Menu";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";

export const metadata: Metadata = {
  title: "ALGO HEIST · dev",
  robots: { index: false },
};

/** Every page under /dev. A new one goes in this list. */
const PAGES = [
  { tag: "Sound", text: "/dev/ambiance  the office with sound, and the candidates for every sound", href: "/dev/ambiance" },
  { tag: "View", text: "/dev/view      360 photos to choose from for the office windows", href: "/dev/view" },
  { tag: "Heist", text: "/dev/heist     the rooms, playable, with their solutions", href: "/dev/heist" },
  { tag: "Teams", text: "/dev/teams     the team list students join, with made-up teams", href: "/dev/teams" },
] as const;

/** The demos. Online too, but nothing in the game links here. */
export default function DevPage() {
  return (
    <Screen>
      <TitleBar>dev</TitleBar>
      <main className="min-h-0"><Menu label="Dev pages" items={PAGES} /></main>
      <KeyBar keys={[{ key: "Enter", label: "Open" }]} />
    </Screen>
  );
}
