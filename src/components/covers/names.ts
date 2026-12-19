// Every cover a post or idea can pick by name. Add the name here
// and the component in Cover.astro when you make a new one.
export const coverNames = ["bars", "clone", "grind"] as const;
export type CoverName = (typeof coverNames)[number];
