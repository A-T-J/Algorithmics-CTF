import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/*
 * Who may host: a browser that has typed HOST_PASSWORD once. It is a setting of the server (.env.local, and
 * Vercel's environment variables), never in the code: the repository is public. Without it nobody can host.
 * Until teachers have accounts (lib/api.ts), it keeps students away from the rooms' solutions.
 */

const COOKIE = "algoheist-host";
const HALF_A_YEAR = 180 * 24 * 60 * 60;

const digest = (text: string) => createHash("sha256").update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
/** What an unlocked browser keeps. It is made from the password, so a new password locks every browser again. */
const passFor = (password: string) => createHmac("sha256", password).update(COOKIE).digest("hex");

export async function canHost(): Promise<boolean> {
  const kept = (await cookies()).get(COOKIE)?.value, password = process.env.HOST_PASSWORD;
  return !!kept && !!password && same(kept, passFor(password));
}

/** Unlocks this browser. Returns what went wrong, or null. */
export async function unlock(typed: string): Promise<string | null> {
  const password = process.env.HOST_PASSWORD;
  if (!password) return "The server has no password yet: set HOST_PASSWORD.";
  if (!same(typed, password)) {
    await new Promise(r => setTimeout(r, 1000));     // guessing takes a while
    return "Wrong password.";
  }
  (await cookies()).set(COOKIE, passFor(password), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: HALF_A_YEAR,
  });
  return null;
}
