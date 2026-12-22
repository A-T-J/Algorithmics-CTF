import { redirect } from "next/navigation";

/** The chooser lives at / now; old links land there. */
export default function HomePage() {
  redirect("/");
}