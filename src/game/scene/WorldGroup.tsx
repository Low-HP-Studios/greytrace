import type { ReactNode } from "react";
import { WORLD_USER_DATA } from "./runtime/ballistics";

/**
 * All that is mounted for one world (practice-maps.ts). It stays built while
 * another one is played, so going back is quick: then it is not drawn, and no
 * bullet meets it (`collectBulletHittables`).
 */
export function WorldGroup({ shown, name, children }: { shown: boolean; name: string; children: ReactNode }) {
  return <group name={name} visible={shown} userData={WORLD_USER_DATA}>{children}</group>;
}
