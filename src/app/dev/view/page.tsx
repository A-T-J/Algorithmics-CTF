import type { Metadata } from "next";
import ViewDemo from "@/components/dev/ViewDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · view",
  robots: { index: false },
};

/** 360° photos to choose from for the office windows. */
export default function ViewPage() {
  return <ViewDemo />;
}
