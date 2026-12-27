import { Suspense } from "react";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import HostLock from "@/components/home/HostLock";
import HostScreen from "@/components/home/HostScreen";
import { canHost } from "@/lib/host/access";

export default function HostPage() {
  return (
    <Suspense fallback={<Screen><TitleBar>host an event</TitleBar><main /></Screen>}>
      <Host />
    </Suspense>
  );
}

const Host = async () => ((await canHost()) ? <HostScreen /> : <HostLock />);
