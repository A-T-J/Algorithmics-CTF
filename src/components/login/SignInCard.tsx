"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import ArtificialslopLogo from "@/components/ArtificialslopLogo";
import { describeEvent, lookupEvent, teamMembers, type EventInfo } from "@/lib/events";

export interface SignInDetails {
  event: EventInfo;
  team: string | null;
  name: string;
}

type Step = "code" | "team" | "name";

const HELP: Record<Step, string> = {
  code: "",
  team: "Use the same team name as your teammates.",
  name: "This is how you show up on the scoreboard.",
};

const focusRing = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-corp/45";

/** Artificialslop's employee sign-in card: event code, then team (team events only), then name. */
export default function SignInCard({ hidden, onSignIn }: { hidden: boolean; onSignIn: (d: SignInDetails) => void }) {
  const [step, setStep] = useState<Step>("code");
  const [values, setValues] = useState<Record<Step, string>>({ code: "", team: "", name: "" });
  const [help, setHelp] = useState<Record<Step, string>>(HELP);
  const [bad, setBad] = useState<Step | null>(null);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const teamRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const refs: Record<Step, RefObject<HTMLInputElement | null>> = { code: codeRef, team: teamRef, name: nameRef };

  // keep the cursor in the current field
  useEffect(() => {
    if (hidden) return;
    const input = { code: codeRef, team: teamRef, name: nameRef }[step].current;
    input?.focus();
    const keep = (e: PointerEvent) => {
      if ((e.target as Element).closest("form, [data-keep-focus]")) return;
      e.preventDefault();
      input?.focus();
    };
    addEventListener("pointerdown", keep);
    return () => removeEventListener("pointerdown", keep);
  }, [step, hidden]);

  function fail(field: Step, message: string) {
    setBad(field);
    setHelp(h => ({ ...h, [field]: message }));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setBad(null);
    if (step === "code") {
      const ev = lookupEvent(values.code);         // every code is accepted until there is a backend
      setEvent(ev);
      setHelp(h => ({ ...h, code: describeEvent(ev) }));
      setStep(ev.teams ? "team" : "name");
    } else if (step === "team") {
      const team = values.team.trim();
      if (team.length < 2) return fail("team", "Enter a team name.");
      const mates = teamMembers(team);
      setHelp(h => ({ ...h, team: mates ? `You're joining ${mates.join(" and ")}.` : "This starts a new team." }));
      setStep("name");
    } else {
      const name = values.name.trim();
      if (name.length < 2) return fail("name", "Enter your name.");
      setHelp(h => ({ ...h, name: HELP.name }));
      onSignIn({ event: event ?? lookupEvent(values.code), team: event?.teams ? values.team.trim() : null, name });
    }
  }

  function back() {
    setBad(null);
    if (step === "name" && event?.teams) {
      setStep("team");
      setHelp(h => ({ ...h, team: HELP.team }));
    } else if (step !== "code") {
      setStep("code");
      setEvent(null);
      setHelp(HELP);
    }
  }

  // Esc goes back one step
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") back(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  function change(field: Step, value: string) {
    setValues(v => ({ ...v, [field]: field === "code" ? value.toUpperCase().replace(/\s/g, "") : value }));
    if (bad === field) {
      setBad(null);
      setHelp(h => ({ ...h, [field]: HELP[field] }));
    }
  }

  const field = (id: Step, label: string, maxLength: number, show: boolean) => (
    <div className="mb-4 short:mb-2.5" hidden={!show}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-[#2b3546]">{label}</label>
      <input
        id={id}
        ref={refs[id]}
        value={values[id]}
        onChange={e => change(id, e.target.value)}
        readOnly={step !== id}
        maxLength={maxLength}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize={id === "code" ? "characters" : "words"}
        aria-invalid={bad === id || undefined}
        aria-describedby={help[id] ? `${id}-help` : undefined}
        className={[
          "h-11 w-full rounded-md border bg-white px-3 text-base text-ink transition-[border-color,box-shadow] duration-150 focus:outline-none short:h-10",
          "read-only:bg-[#f3f5f8] read-only:text-[#4b5566]",
          bad === id
            ? "border-bad shadow-[0_0_0_3px_rgba(198,40,40,.12)]"
            : "border-line focus:border-corp focus:shadow-[0_0_0_3px_rgba(31,95,214,.18)]",
        ].join(" ")}
      />
      {help[id] && (
        <p id={`${id}-help`} aria-live="polite" className={`mt-1.5 text-[13px] ${bad === id ? "text-bad" : "text-muted"}`}>
          {help[id]}
        </p>
      )}
    </div>
  );

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      aria-label="Sign in"
      inert={hidden}
      className={[
        "fixed left-[6vw] top-1/2 max-h-[calc(100vh-32px)] w-[min(420px,40vw)] overflow-y-auto rounded-[10px] bg-white px-10 pt-[34px] pb-5",
        "shadow-[0_1px_2px_rgba(16,32,61,.08),0_18px_50px_rgba(16,32,61,.3)] transition-[opacity,translate] duration-450",
        "max-[900px]:w-[88vw] short:px-8 short:pt-[22px] short:pb-3",
        hidden ? "pointer-events-none -translate-x-3.5 -translate-y-1/2 opacity-0" : "-translate-y-1/2",
      ].join(" ")}
    >
      <div className="flex items-center gap-[9px] font-bold text-navy">
        <ArtificialslopLogo />
        Artificialslop
        <span className="ml-0.5 border-l border-[#d7dce4] pl-2.5 font-medium text-muted">Employee sign-in</span>
      </div>
      <h1 className="mt-[30px] text-[40px] leading-none font-extrabold tracking-[-0.02em] text-navy short:mt-4 short:text-[34px]">ALGO HEIST</h1>
      <h2 className="mt-2 text-[15px] font-semibold tracking-[0.08em] text-corp short:mt-1">CTF</h2>
      <p className="mt-3.5 mb-6 text-muted short:mt-2.5 short:mb-3.5">Program the robot to crack four locks and open the safe.</p>

      {field("code", "Event code", 12, true)}
      {field("team", "Team name", 18, !!event?.teams && step !== "code")}
      {field("name", "Your name", 16, step === "name")}

      <div className="mt-[22px] flex items-center gap-2.5 short:mt-3">
        {step !== "code" && (
          <button type="button" onClick={back} className={`h-11 rounded-md border border-line bg-white px-4 font-semibold text-ink hover:bg-[#f3f5f8] short:h-10 ${focusRing}`}>
            Back
          </button>
        )}
        <button type="submit" className={`h-11 flex-1 rounded-md bg-corp font-semibold text-white hover:bg-corp-dark short:h-10 ${focusRing}`}>
          {step === "name" ? "Sign in" : "Next"}
        </button>
      </div>
      <p className="mt-4 text-[13px] text-muted short:mt-2.5">Forgot your code? Ask your teacher.</p>
      <p className="mt-[22px] border-t border-[#e7eaef] pt-3.5 text-[12px] text-[#8a93a3] short:mt-3 short:pt-2.5">
        © Artificialslop Corporation · Powered by ADAM™
      </p>
    </form>
  );
}
