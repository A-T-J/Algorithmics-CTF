import type { Metadata } from "next";
import PlayScreen from "@/components/play/PlayScreen";

export const metadata: Metadata = {
  title: "ALGO HEIST CTF",
};

export default function PlayPage() {
  return <PlayScreen />;
}