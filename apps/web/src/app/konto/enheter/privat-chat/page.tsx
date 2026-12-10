import type { Metadata } from "next";
import { DeviceList } from "@/chat/device-list";

export const metadata: Metadata = {
  title: "Enheter for privat chat – Lånbort",
};

export default function ChatDevicesPage() {
  return (
    <main>
      <DeviceList />
    </main>
  );
}
