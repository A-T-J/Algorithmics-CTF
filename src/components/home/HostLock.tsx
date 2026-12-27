"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { unlockHost } from "@/app/host/actions";
import Button from "@/components/crt/Button";
import Dialog from "@/components/crt/Dialog";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";

/** /host before its password (lib/host/access.ts): students stop here. */
export default function HostLock() {
  const router = useRouter();
  const [error, unlock, checking] = useActionState(unlockHost, null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!checking) input.current?.focus(); }, [checking]);

  return (
    <Screen>
      <TitleBar>host an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="teachers only">
          <form action={unlock} aria-label="Teachers only">
            <Field
              ref={input} label="Password" name="password" type="password" size={24} autoComplete="current-password"
              readOnly={checking} help="Students: go back and pick Join." error={!checking && error}
            />
            <div className="mt-6 flex justify-end"><Button type="submit" disabled={checking}>{checking ? "Checking" : "Open"}</Button></div>
          </form>
        </Dialog>
      </main>
      <KeyBar keys={[{ key: "Enter", label: "Open" }, { key: "Escape", label: "Back", onPress: () => router.push("/") }]} />
    </Screen>
  );
}
