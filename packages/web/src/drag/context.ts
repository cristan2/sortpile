import { createContext } from "svelte";
import type { DragController } from "./controller.ts";

/** `App` provides the one drag controller; components get its actions with `getDrag()`. */
export const [getDrag, setDrag] = createContext<DragController>();
