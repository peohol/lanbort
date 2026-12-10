import type { Metadata } from "next";

export const metadata: Metadata = { title: "Mine enheter – Lånbort" };

/**
 * The signed-in devices come here with ADR-0012 §9; until then there is
 * nothing of private chat to see on them.
 */
export default function DevicesPage() {
  return (
    <main>
      <p className="quiet">
        Privat chat trenger ikke lenger noe oppsett på enhetene dine. Du leser
        samtalene dine på alle enhetene du er logget inn på.
      </p>
    </main>
  );
}
