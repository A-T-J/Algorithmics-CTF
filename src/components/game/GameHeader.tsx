import TitleBar from "@/components/crt/TitleBar";

/** The title bar, with the task you are on. */
export default function GameHeader({ name, index, total }: { name: string; index: number; total: number }) {
  return <TitleBar>task {index + 1} of {total}: {name.toLowerCase()}</TitleBar>;
}
