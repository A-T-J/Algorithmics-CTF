import type { Metadata } from "next";
import Game from "@/components/game/Game";

export const metadata: Metadata = {
  title: "ALGO HEIST CTF",
};

export default function PlayPage() {
  return <Game />;
}
