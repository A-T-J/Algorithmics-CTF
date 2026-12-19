import LoginScreen from "@/components/login/LoginScreen";

export default function Home() {
  // the sign-in UI is parked while we explore the office; drop `freecam` to bring it back
  return <LoginScreen freecam />;
}
