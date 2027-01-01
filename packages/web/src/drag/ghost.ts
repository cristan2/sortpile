import { STACKED_FACE_CLASS } from "../stackedFace.ts";
import type { Box } from "./geometry.ts";

/** Marks the element a drag's layer goes into, so the ghost keeps that element's inherited styles. */
const HOST_SELECTOR = "[data-drag-host]";

/** A copy of an element that can't take focus, be read out, or be found by the app's own selectors. */
function inertCopy(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    for (const { name } of [...node.attributes]) {
      if (
        name === "id" ||
        name === "tabindex" ||
        name.startsWith("data-") ||
        name.startsWith("aria-")
      )
        node.removeAttribute(name);
    }
  }
  // Its margins would offset it inside the ghost.
  copy.style.margin = "0";
  return copy;
}

/**
 * What a drag shows (§8.2, §8.3): a layer over the page that never takes the pointer, holding the ghost
 * (a copy of the dragged element, moved with `transform`) and the insertion line. Styled by the
 * `.drag-*` classes in `app.css`.
 *
 * The layer goes inside the nearest `[data-drag-host]` (the Board) or else the body, so a Card's ghost
 * keeps the Board's compact or simple face. It takes the stacked face from the Column or panel the element
 * is in, which it is outside of. The host must not get a `transform`, `filter` or `contain`, or the
 * layer's `position: fixed` would stop following the viewport.
 */
export class DragLayer {
  readonly #layer: HTMLElement;
  readonly #ghost: HTMLElement;
  readonly #line: HTMLElement;

  /** `shown` is what the ghost copies: the dragged element, or a part of it such as a List's header. */
  constructor(dragged: HTMLElement, shown: HTMLElement) {
    const rect = shown.getBoundingClientRect();
    this.#layer = document.createElement("div");
    this.#layer.className = "drag-layer";
    this.#layer.classList.toggle(
      STACKED_FACE_CLASS,
      dragged.closest(`.${STACKED_FACE_CLASS}`) !== null,
    );
    this.#layer.setAttribute("aria-hidden", "true");
    this.#ghost = document.createElement("div");
    this.#ghost.className = "drag-ghost";
    this.#ghost.style.left = `${rect.left}px`;
    this.#ghost.style.top = `${rect.top}px`;
    this.#ghost.style.width = `${rect.width}px`;
    this.#ghost.append(inertCopy(shown));
    this.#line = document.createElement("div");
    this.#line.className = "drag-indicator";
    this.#line.hidden = true;
    this.#layer.append(this.#line, this.#ghost);
    const host = dragged.closest<HTMLElement>(HOST_SELECTOR) ?? document.body;
    host.append(this.#layer);
  }

  /** Moves the ghost by how far the pointer has moved since it went down. */
  moveGhost(dx: number, dy: number): void {
    this.#ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }

  /** Shows the insertion line at a box, or hides it. */
  showLine(box: Box | null): void {
    this.#line.classList.remove("around");
    this.#mark(box);
  }

  /** Outlines a zone that takes a drop as a whole. */
  showOutline(box: Box): void {
    this.#line.classList.add("around");
    this.#mark(box);
  }

  #mark(box: Box | null): void {
    const line = this.#line;
    line.hidden = box === null;
    if (box === null) return;
    line.style.left = `${box.left}px`;
    line.style.top = `${box.top}px`;
    line.style.width = `${box.right - box.left}px`;
    line.style.height = `${box.bottom - box.top}px`;
  }

  remove(): void {
    this.#layer.remove();
  }
}
