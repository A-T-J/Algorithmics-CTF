import type { Task } from "@/lib/game/tasks";
import TitleBar from "@/components/crt/TitleBar";

/** The title bar, with the task you are on. */
export default function GameHeader({ task, index, total }: { task: Task; index: number; total: number }) {
  return <TitleBar>task {index + 1} of {total}: the {task.room.toLowerCase()}</TitleBar>;
}
