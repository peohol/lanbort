import type { Metadata } from "next";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { noAttention } from "@lanbort/contracts";
import { readAttention } from "@lanbort/domain";
import { Announcer } from "@/components/announcer";
import { AppShell } from "@/components/app-shell";
import { AppUpdated } from "@/components/app-updated";
import { ForgetEncryptedChat } from "@/chat/forget-encrypted-chat";
import { AttentionProvider } from "@/components/attention";
import { NavigationProgress } from "@/components/navigation-progress";
import { NetworkStatus } from "@/components/network-status";
import { DraftAccount } from "@/components/use-draft";
import { restingNotice } from "@/presentation/account";
import { themeAttribute } from "@/presentation/theme";
import { getPageAccount, pageQuery } from "@/server/session";
import { readTheme } from "@/server/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lånbort",
  description: "Lån ting av mennesker du stoler på.",
};

/** The text and heading fonts' common subset, fetched with the page. */
const fonts = [
  "/fonts/atkinson-hyperlegible-next-latin.woff2",
  "/fonts/quicksand-latin.woff2",
];

/**
 * Every page, in the app's frame for a signed-in user, and the `layer`
 * slot: Konto or Varsler over the page when opened from the app
 * (UX-IA-020, `@layer`).
 */
export default async function RootLayout({
  children,
  layer,
}: Readonly<{ children: ReactNode; layer: ReactNode }>) {
  for (const font of fonts) {
    preload(font, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }

  const account = await getPageAccount();
  // An account that is not active keeps the frame: it still has loans,
  // cases and notifications to see to (PS-ADM-002).
  const signedIn =
    account !== null && account.status !== "pending_registration";
  const [attention, theme] = await Promise.all([
    signedIn ? pageQuery(readAttention, {}) : null,
    readTheme(),
  ]);

  return (
    // The chosen theme is on the page from the start, so it never flashes.
    <html lang="nb" data-theme={themeAttribute(theme)}>
      <body>
        <DraftAccount userId={signedIn ? account.userId : null}>
          <NavigationProgress />
          <div className="app-notices">
            <NetworkStatus />
            <AppUpdated />
          </div>
          {signedIn ? (
            <AttentionProvider initial={attention ?? noAttention}>
              <ForgetEncryptedChat userId={account.userId} />
              <AppShell
                realName={account.realName ?? ""}
                pictureId={account.picture.pictureId}
                notice={restingNotice(account.status)}
              >
                {children}
              </AppShell>
            </AttentionProvider>
          ) : (
            children
          )}
          {layer}
        </DraftAccount>
        <Announcer />
      </body>
    </html>
  );
}
