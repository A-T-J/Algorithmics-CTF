import type { Room, TeamScore } from "@/lib/api";

/** The event's teams, best first. `mine` is highlighted. */
export default function Scoreboard({ board, rooms, mine }: { board: readonly TeamScore[]; rooms: readonly Room[]; mine?: string }) {
  return (
    <table className="w-full border-collapse text-left">
      <thead className="text-ph-dim">
        <tr><th className="pr-[2ch] font-normal">#</th><th className="font-normal">team</th><th className="px-[2ch] font-normal">doors</th><th className="text-right font-normal">points</th></tr>
      </thead>
      <tbody>
        {board.map(t => {
          const names = t.players.map(p => p.name).join(", ");
          return (
            <tr key={t.teamId} className={`align-top ${t.teamId === mine ? "text-ph-hi" : ""}`}>
              <td className="pr-[2ch]">{t.rank}</td>
              <td className="max-w-0 w-full truncate">{t.name}{names !== t.name && <span className="text-ph-dim">  {names}</span>}</td>
              <td className="px-[2ch] whitespace-nowrap" aria-label={`${t.opened.length} of ${rooms.length} open`}>
                {rooms.map(r => <span key={r.number} className={t.opened.includes(r.number) ? "" : "text-ph-faint"}>{t.opened.includes(r.number) ? "[x]" : "[ ]"}</span>)}
              </td>
              <td className="text-right">{t.points}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
