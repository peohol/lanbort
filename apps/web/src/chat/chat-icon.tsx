import { circle, type IconShape, IconSvg } from "@/components/icon";

/**
 * Line icons only private chat uses, drawn like the app's `Icon` (one
 * stroke on a 24-point grid). Like those, they stand beside words that say
 * what they mean.
 */
const shapes = {
  send: "M5 12h14M13 6l6 6-6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  more: {
    fills: {
      ink: `${circle(6, 12, 1.5)}${circle(12, 12, 1.5)}${circle(18, 12, 1.5)}`,
    },
  },
  // A screen and a phone: all of one's devices (Mine enheter).
  anyDevice: {
    line: "M12.5 15.5h-8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2H15a2 2 0 0 1 2 2v1.5M16 9h4a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM5.5 19.5h6",
    fills: { ink: circle(18, 18.7, 0.85) },
  },
} satisfies Record<string, IconShape>;

export type ChatIconName = keyof typeof shapes;

export const ChatIcon = ({ name }: { name: ChatIconName }) => (
  <IconSvg shape={shapes[name]} />
);
