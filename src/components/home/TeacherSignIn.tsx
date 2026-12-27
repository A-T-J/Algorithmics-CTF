"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Button from "@/components/crt/Button";
import Dialog from "@/components/crt/Dialog";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import { USERNAME, enterTeacher, errorText } from "@/lib/api";

/** /host after its password: whose events and saved setups are these? One button logs in, or makes the account. */
export default function TeacherSignIn({ onSignedIn, onBack }: { onSignedIn: (username: string) => void; onBack: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ field: "username" | "password"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => { first.current?.focus(); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const who = username.trim();
    if (!USERNAME.test(who)) return setError({ field: "username", text: "3 characters or more: letters, digits, - and _." });
    if (password.length < 6) return setError({ field: "password", text: "Passwords have 6 characters or more." });
    setBusy(true);
    setError(null);
    try {
      await enterTeacher(who, password);
      onSignedIn(who.toLowerCase());
    } catch (err) {
      setError({ field: "password", text: errorText(err) });
      setBusy(false);
    }
  }

  const action = busy ? "Wait" : "Create / log in";
  return (
    <Screen>
      <TitleBar>host an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="your account">
          <form onSubmit={submit} noValidate aria-label="Your account" className="space-y-5">
            <Field
              ref={first} label="Username" maxLength={24} autoComplete="username" autoCapitalize="none"
              value={username} readOnly={busy} onChange={e => { setUsername(e.target.value); setError(null); }}
              help="A new username makes a new account." error={error?.field === "username" && error.text}
            />
            <Field
              label="Password" type="password" size={24} autoComplete="current-password"
              value={password} readOnly={busy} onChange={e => { setPassword(e.target.value); setError(null); }}
              help="Your own, not the one for this page." error={error?.field === "password" && error.text}
            />
            <div className="mt-6 flex justify-end"><Button type="submit" disabled={busy}>{action}</Button></div>
          </form>
        </Dialog>
      </main>
      <KeyBar keys={[{ key: "Enter", label: action }, { key: "Escape", label: "Back", onPress: onBack }]} />
    </Screen>
  );
}
