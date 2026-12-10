import type { ReactNode } from "react";
import styles from "./chat.module.css";
import { Icon, type IconName } from "@/components/icon";

export interface Point {
  icon: IconName;
  text: ReactNode;
}

/**
 * What something means, one short point per line with an icon beside it
 * (Tomat: who sees a report about a possible death).
 */
export function Points({
  heading,
  points,
}: {
  heading?: string;
  points: readonly Point[];
}) {
  return (
    <>
      {heading && <h3 className={styles.pointsHeading}>{heading}</h3>}
      <ul className={styles.points}>
        {points.map((point, index) => (
          <li key={index}>
            <Icon name={point.icon} />
            <span>{point.text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
