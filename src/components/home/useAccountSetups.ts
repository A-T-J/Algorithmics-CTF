import { useEffect, useState } from "react";
import { deleteSetup, errorText, mySetups, saveSetup } from "@/lib/api";
import { keepSetupsIn, loadSetups, replaceSetups, validRooms, type RoomSettings, type SavedSetup } from "@/lib/heist/settings";

/** whose setups this browser has; missing = they were saved before there were accounts */
const OWNER = "algoheist.setups.owner";

/**
 * While a teacher is logged in, their saved setups live in their account: this browser shows those, and what they
 * save or delete goes there too. Setups from before there were accounts move into the first one that logs in.
 * Returns why that isn't working, or null.
 */
export function useAccountSetups(username: string | null): string | null {
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!username) return;
    let gone = false;
    const report = (e: unknown) => { if (!gone) setProblem(errorText(e)); };

    async function open(username: string) {
      const kept = await mySetups();
      if (gone) return;
      const theirs = kept.filter((s): s is SavedSetup => validRooms(s.rooms as RoomSettings[]));
      const older = localStorage.getItem(OWNER) ? [] : loadSetups().filter(s => !kept.some(k => k.name === s.name));
      replaceSetups([...theirs, ...older]);
      keepSetupsIn({
        save: s => void saveSetup(s.name, s.rooms).catch(report),
        remove: name => void deleteSetup(name).catch(report),
      });
      setProblem(null);
      for (const s of older) await saveSetup(s.name, s.rooms);
      localStorage.setItem(OWNER, username);
    }
    open(username).catch(report);
    return () => { gone = true; keepSetupsIn(null); };
  }, [username]);

  return problem;
}
