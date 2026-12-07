import { createContext } from "svelte";

/** Whether the browser agreed to keep the data (§11.2); `undefined` before it was asked. */
export type Persisted = () => Promise<boolean | undefined>;

/** `App` provides it, for the About panel. */
export const [getPersisted, setPersisted] = createContext<Persisted>();
