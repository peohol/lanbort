import {
  circle,
  deviceShapes,
  Icon,
  type IconName,
  type IconShape,
  IconSvg,
} from "@/components/icon";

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
  // A phone: devices in general. Each kind of device, as in the app's.
  device: deviceShapes.mobile,
  ...deviceShapes,
  signOut: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9",
  key: `${circle(7, 12, 4)}M11 12h10v3M17 12v3`,
  copy: "M9 9h11v11H9zM5 15V4h11",
} satisfies Record<string, IconShape>;

export type ChatIconName = keyof typeof shapes;

export const ChatIcon = ({ name }: { name: ChatIconName }) => (
  <IconSvg shape={shapes[name]} />
);

/** Any icon chat shows: the app's own, or one of chat's. */
export type AnyIconName = IconName | ChatIconName;

export const AnyIcon = ({ name }: { name: AnyIconName }) =>
  name in shapes ? (
    <ChatIcon name={name as ChatIconName} />
  ) : (
    <Icon name={name as IconName} />
  );
