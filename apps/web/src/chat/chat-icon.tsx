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
} satisfies Record<string, IconShape>;

export type ChatIconName = keyof typeof shapes;

export const ChatIcon = ({ name }: { name: ChatIconName }) => (
  <IconSvg shape={shapes[name]} />
);
