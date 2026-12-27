"use server";

import { unlock } from "@/lib/host/access";

/** The password form of /host. With the cookie it sets, Next.js draws the page again, unlocked. */
export async function unlockHost(_: string | null, form: FormData): Promise<string | null> {
  return unlock(String(form.get("password") ?? ""));
}
