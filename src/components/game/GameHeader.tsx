import { useSyncExternalStore } from "react";
import TitleBar from "@/components/crt/TitleBar";
import type { EventState } from "@/lib/api";
import type { Session } from "@/lib/team/session";
import { useClock } from "./useClock";

/** What the server last said about the event; null in open practice. */
export const useEventState = (session: Session | null): EventState | null =>
  useSyncExternalStore(session?.subscribe ?? never, () => session?.state ?? null, () => null);
const never = () => () => {};

/** The title bar, with the task you are on, and in an event the clock and your place. */
export default function GameHeader({ name, index, total, session }: { name: string; index: number; total: number; session: Session | null }) {
  const state = useEventState(session), clock = useClock(state && session!.endsAt);
  const us = state?.board.find(t => t.teamId === session!.me.teamId);
  return (
    <TitleBar>
      task {index + 1} of {total}: {name.toLowerCase()}
      {state && <>   ·  {!state.event.startedAt ? "waiting for the teacher to start" : clock?.over ? "time is up" : clock?.text ?? ""}</>}
      {us && state?.event.startedAt && <>  ·  #{us.rank}, {us.points} points</>}
    </TitleBar>
  );
}
