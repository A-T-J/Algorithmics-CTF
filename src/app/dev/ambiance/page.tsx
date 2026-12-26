import type { Metadata } from "next";
import AmbianceDemo from "@/components/dev/AmbianceDemo";

export const metadata: Metadata = {
  title: "ALGO HEIST · ambiance",
  robots: { index: false },
};

/** Example sounds and small signs of life in the office, to judge. */
export default function AmbiancePage() {
  return <AmbianceDemo />;
}
