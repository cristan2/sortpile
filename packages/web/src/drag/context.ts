import { createContext } from "svelte";
import type { DragController } from "./controller.ts";

/** `App`, or `SharedBoard` on a Share link's page, provides the one drag controller; components get its actions with `getDrag()`. */
export const [getDrag, setDrag] = createContext<DragController>();
