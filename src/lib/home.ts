import type { CoverName } from "../components/covers/names";

/**
 * Interactive widgets that fill an empty half slot on the homepage.
 * They aren't tied to any article; they're used in this order, then repeat.
 */
export const fillers: CoverName[] = ["grind", "clone"];

export type Size = "full" | "half";
export type Slot<T> = { kind: "entry"; size: Size; entry: T } | { kind: "filler"; cover: CoverName };

/**
 * Turns entries (newest first) into homepage slots. A full entry takes a row.
 * Two half entries in a row share one; a half entry with no half partner next
 * to it gets a filler widget beside it.
 */
export function layOut<T>(entries: { size: Size; entry: T }[]): Slot<T>[] {
  const slots: Slot<T>[] = [];
  let used = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    slots.push({ kind: "entry", ...e });
    if (e.size === "full") continue;
    const next = entries[i + 1];
    if (next?.size === "half") {
      slots.push({ kind: "entry", ...next });
      i++;
    } else if (fillers.length) {
      slots.push({ kind: "filler", cover: fillers[used++ % fillers.length] });
    }
  }
  return slots;
}
