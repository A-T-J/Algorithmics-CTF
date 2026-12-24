import type { Metadata } from "next";
import { Caveat, Inter, Permanent_Marker, VT323 } from "next/font/google";
import ServiceWorker from "@/components/ServiceWorker";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// the terminal font on the CRT screens
const vt323 = VT323({
  variable: "--font-vt323",
  weight: "400",
  subsets: ["latin"],
});

// handwriting painted into the office's textures (box labels, whiteboard, sticky notes);
// only the 3D office asks for them, so they are not preloaded on every page
const marker = Permanent_Marker({
  variable: "--font-marker",
  weight: "400",
  subsets: ["latin"],
  preload: false,
});
const hand = Caveat({
  variable: "--font-hand",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  title: "ALGO HEIST CTF",
  description: "Program the robot to crack four locks and open the safe.",
  // the game is dark already: the Dark Reader extension would repaint its greens and the CRT effect
  other: { "darkreader-lock": "true" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // extensions mark <html> before React starts: not an error of ours
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${vt323.variable} ${marker.variable} ${hand.variable} h-full antialiased`}>
      <body className="h-full font-sans">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
