import Link from "next/link";
import type { Task } from "@/lib/game/tasks";
import type { Player } from "@/lib/storage";

/** The title bar, in inverse video: the game, the task, who is playing. */
export default function GameHeader({ task, index, total, player }: {
  task: Task;
  index: number;
  total: number;
  player: Player | null;
}) {
  return (
    <header className="inverse flex items-center justify-between px-[1ch] whitespace-pre">
      <h1 className="font-normal">
        <b className="font-normal tracking-[0.2ch]">ALGO HEIST</b>   task {index + 1} of {total}: the {task.room.toLowerCase()}
      </h1>
      {player
        ? <span>{player.name}{player.team && `  ·  ${player.team}`}</span>
        : <Link href="/" className="underline-offset-2 hover:underline">sign in</Link>}
    </header>
  );
}
