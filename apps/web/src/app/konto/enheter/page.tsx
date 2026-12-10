import type { SignedInDevice } from "@lanbort/contracts";
import { listSignedInDevices } from "@lanbort/domain";
import type { Metadata } from "next";
import { ChatIcon } from "@/chat/chat-icon";
import { ConfirmAction } from "@/components/confirm-action";
import { Icon } from "@/components/icon";
import { MenuList, MenuRow } from "@/components/menu-list";
import { PageHeader } from "@/components/page-header";
import { Tag } from "@/components/tag";
import { describeUserAgent } from "@/devices/device-detection";
import { deviceIcon, suggestedName } from "@/devices/device-names";
import { chatDevicesHref } from "@/navigation/chat";
import { formatDate, formatShortTime } from "@/presentation/dates";
import { chatEnabled } from "@/server/chat-enabled";
import { pageQuery, requirePageAccount } from "@/server/session";

export const metadata: Metadata = { title: "Mine enheter – Lånbort" };

/** A device as the list shows it: by what its browser said it is. */
function shown(device: SignedInDevice) {
  const description = describeUserAgent(device.userAgent);
  const name = (description && suggestedName(description)) ?? "Ukjent enhet";
  const signedIn = `Logget inn ${formatDate(device.signedInAt)}`;

  return {
    name,
    icon: deviceIcon(description),
    detail: device.current
      ? signedIn
      : `Sist i bruk ${formatShortTime(device.lastActiveAt)} · ${signedIn.toLowerCase()}`,
  };
}

/** Signs one device out, after saying what that means (UX-INT-007). */
function SignOutDevice({
  device,
  name,
}: {
  device: SignedInDevice;
  name: string;
}) {
  return (
    <ConfirmAction
      label="Logg ut"
      title={`Logge ut ${name}?`}
      consequences={{
        gone: [
          "Innloggingen på enheten. Den må logge inn på nytt med en kode fra e-posten din.",
        ],
        stays: ["Alt i kontoen din, og innloggingen på denne enheten."],
      }}
      confirmLabel="Logg ut enheten"
      path="/api/account/devices/sign-out"
      body={{ sessionId: device.sessionId }}
      idempotent={false}
    />
  );
}

/**
 * Until private chat no longer has devices of its own (ADR-0012 §10), the
 * way to them, where chat is on.
 */
async function ChatDevicesRow() {
  return (await chatEnabled()) ? (
    <MenuList>
      <MenuRow
        href={chatDevicesHref}
        icon={<ChatIcon name="anyDevice" />}
        label="Enheter for privat chat"
      />
    </MenuList>
  ) : null;
}

/**
 * Mine enheter (ADR-0012 §9): the devices signed in to the account, this
 * one first, and signing out one that is lost or not known. Signing in
 * itself (e-mail code, stewards' passkeys) is as before.
 */
export default async function SignedInDevicesPage() {
  await requirePageAccount();
  const devices = (await pageQuery(listSignedInDevices, {}))?.devices ?? [];

  return (
    <main>
      <PageHeader title="Mine enheter" icon={<Icon name="anyDevice" />}>
        Her er du logget inn. Har du mistet en enhet, eller kjenner du ikke
        igjen en, logg den ut.
      </PageHeader>
      <MenuList>
        {devices.map((device) => {
          const { name, icon, detail } = shown(device);

          return (
            <MenuRow
              key={device.sessionId}
              icon={icon}
              label={name}
              detail={detail}
              end={device.current && <Tag>Denne enheten</Tag>}
              actions={
                !device.current && <SignOutDevice device={device} name={name} />
              }
            />
          );
        })}
      </MenuList>
      <ChatDevicesRow />
    </main>
  );
}
