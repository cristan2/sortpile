import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_SPEED_PX,
  DRAG_THRESHOLD_PX,
  INDICATOR_THICKNESS_PX,
  NO_DRAG_SELECTOR,
} from "./constants.ts";
import {
  autoScrollStep,
  indicatorBox,
  insertionIndex,
  pastThreshold,
  zoneAt,
  type Axis,
  type Box,
  type Point,
} from "./geometry.ts";
import type { DragSource, DragSourceKind, Drop, DropTarget } from "./types.ts";

export interface DraggableOptions {
  source: DragSource;
  /** A selector for the part of the element that starts a drag (a List's header); default all of it. */
  handle?: string;
  /** A selector for the part of the element the ghost copies; default all of it. */
  ghost?: string;
}

export interface DropzoneOptions {
  target: DropTarget;
  accepts: readonly DragSourceKind[];
  axis: Axis;
  /** A selector for the element whose children are the zone's items; default the zone itself. */
  items?: string;
}

export interface AutoscrollOptions {
  axis: Axis;
}

/** A Svelte action, written out so that this module needs nothing from Svelte. */
interface ActionReturn<P> {
  update?: (options: P) => void;
  destroy?: () => void;
}

/** The attribute naming a zone item's id; `draggable` sets it, and a zone's items are its children with it. */
const ID_ATTRIBUTE = "data-drag-id";
/** Marks the element a drag's ghost layer goes into, so the ghost keeps that element's inherited styles. */
const HOST_SELECTOR = "[data-drag-host]";

interface Zone {
  node: HTMLElement;
  options: DropzoneOptions;
}

interface Scroller {
  node: HTMLElement;
  options: AutoscrollOptions;
}

/** A zone's items, measured the first time the pointer enters it during a drag. */
interface Measured {
  container: Box;
  ids: string[];
  boxes: Box[];
}

interface Active {
  node: HTMLElement;
  source: DragSource;
  pointerId: number;
  /** Where the pointer went down, and the ghost's top-left corner then. */
  start: Point;
  point: Point;
  zones: Zone[];
  zoneBoxes: Box[];
  measured: Map<Zone, Measured>;
  scrollers: Scroller[];
  scrollerBoxes: Box[];
  /** Set by a scroll: every cached rectangle is stale. */
  stale: boolean;
  /** Set by a pointer move or a scroll: the ghost and the line need drawing. */
  moved: boolean;
  layer: HTMLElement;
  ghost: HTMLElement;
  indicator: HTMLElement;
  /** The zone and gap the pointer is over now, if any. */
  over: { zone: Zone; index: number } | null;
  frame: number;
}

interface Pending {
  /** The pointerdown, so that an outer draggable sees that an inner one has claimed it. */
  event: PointerEvent;
  node: HTMLElement;
  options: DraggableOptions;
  pointerId: number;
  start: Point;
}

const toBox = (rect: DOMRect): Box => ({
  left: rect.left,
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom,
});

/** The id a source has as an item of a zone. */
function sourceId(source: DragSource): string {
  switch (source.kind) {
    case "card":
      return source.cardId;
    case "item":
      return source.itemId;
    case "list":
      return source.listId;
    case "board":
      return source.boardId;
  }
}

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
 * The drag module of SPEC §8, on pointer events with no library (ADR 0005). Components register through
 * three actions: `draggable` on what can be dragged, `dropzone` on where it can be dropped, and
 * `autoscroll` on what scrolls during a drag. A drop on a zone calls `ondrop` once; nothing else here
 * touches app state, so a drag re-renders nothing (§8.8): only the ghost and the insertion line move.
 *
 * Positions come from rectangles measured when the drag starts (a zone's items only when the pointer
 * first enters it) and measured again only after something scrolls, never on each pointer move.
 */
export class DragController {
  readonly #ondrop: (drop: Drop) => void;
  readonly #zones = new Set<Zone>();
  readonly #scrollers = new Set<Scroller>();
  #pending: Pending | null = null;
  #active: Active | null = null;

  constructor(ondrop: (drop: Drop) => void) {
    this.#ondrop = ondrop;
  }

  /** Whether a drag is in progress (past the threshold). */
  get dragging(): boolean {
    return this.#active !== null;
  }

  readonly draggable = (
    node: HTMLElement,
    initial: DraggableOptions,
  ): ActionReturn<DraggableOptions> => {
    let options = initial;
    node.setAttribute(ID_ATTRIBUTE, sourceId(options.source));
    const onpointerdown = (event: PointerEvent) =>
      this.#down(event, node, options);
    // Links and images have the browser's own drag, which would cancel the pointer events.
    const ondragstart = (event: DragEvent) => event.preventDefault();
    node.addEventListener("pointerdown", onpointerdown);
    node.addEventListener("dragstart", ondragstart);
    return {
      update: (next) => {
        options = next;
        node.setAttribute(ID_ATTRIBUTE, sourceId(options.source));
      },
      destroy: () => {
        node.removeEventListener("pointerdown", onpointerdown);
        node.removeEventListener("dragstart", ondragstart);
        if (this.#active?.node === node) this.cancel();
        if (this.#pending?.node === node) this.#clearPending();
      },
    };
  };

  readonly dropzone = (
    node: HTMLElement,
    options: DropzoneOptions,
  ): ActionReturn<DropzoneOptions> => {
    const zone: Zone = { node, options };
    this.#zones.add(zone);
    return {
      update: (next) => {
        zone.options = next;
      },
      destroy: () => {
        this.#zones.delete(zone);
      },
    };
  };

  readonly autoscroll = (
    node: HTMLElement,
    options: AutoscrollOptions,
  ): ActionReturn<AutoscrollOptions> => {
    const scroller: Scroller = { node, options };
    this.#scrollers.add(scroller);
    return {
      update: (next) => {
        scroller.options = next;
      },
      destroy: () => {
        this.#scrollers.delete(scroller);
      },
    };
  };

  /** Ends a drag with no change (§8.7). */
  cancel(): void {
    this.#clearPending();
    if (this.#active !== null) this.#end();
  }

  destroy(): void {
    this.cancel();
    this.#zones.clear();
    this.#scrollers.clear();
  }

  #down(event: PointerEvent, node: HTMLElement, options: DraggableOptions) {
    // An inner draggable (nearer the target) has claimed it already.
    if (this.#active !== null || this.#pending?.event === event) return;
    if (event.button !== 0 || !event.isPrimary) return;
    const target = event.target as Element;
    const blocker = target.closest(NO_DRAG_SELECTOR);
    if (blocker !== null && node.contains(blocker)) return;
    if (options.handle !== undefined) {
      const handle = target.closest(options.handle);
      if (handle === null || !node.contains(handle)) return;
    }
    this.#pending = {
      event,
      node,
      options,
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
    };
    window.addEventListener("pointermove", this.#onmove, true);
    window.addEventListener("pointerup", this.#onup, true);
    window.addEventListener("pointercancel", this.#oncancel, true);
  }

  #clearPending(): void {
    this.#pending = null;
    if (this.#active !== null) return;
    window.removeEventListener("pointermove", this.#onmove, true);
    window.removeEventListener("pointerup", this.#onup, true);
    window.removeEventListener("pointercancel", this.#oncancel, true);
  }

  readonly #onmove = (event: PointerEvent): void => {
    const point = { x: event.clientX, y: event.clientY };
    const pending = this.#pending;
    if (pending !== null && event.pointerId === pending.pointerId) {
      // The button came up where no pointerup reached the page, such as outside the window.
      if ((event.buttons & 1) === 0) this.#clearPending();
      else if (pastThreshold(pending.start, point, DRAG_THRESHOLD_PX))
        this.#start(pending, point);
      return;
    }
    const active = this.#active;
    if (active === null || event.pointerId !== active.pointerId) return;
    active.point = point;
    active.moved = true;
  };

  readonly #onup = (event: PointerEvent): void => {
    const active = this.#active;
    if (active === null) {
      if (event.pointerId === this.#pending?.pointerId) this.#clearPending();
      return;
    }
    if (event.pointerId !== active.pointerId) return;
    active.point = { x: event.clientX, y: event.clientY };
    this.#locate(active);
    const over = active.over;
    const drop: Drop | null =
      over === null
        ? null
        : {
            source: active.source,
            target: over.zone.options.target,
            index: over.index,
            shownIds: this.#measure(active, over.zone).ids,
          };
    this.#end();
    suppressNextClick();
    if (drop !== null) this.#ondrop(drop);
  };

  readonly #oncancel = (event: PointerEvent): void => {
    const id = this.#active?.pointerId ?? this.#pending?.pointerId;
    if (event.pointerId === id) this.cancel();
  };

  /** During a drag, keys do nothing but Esc, which cancels (§7.5, §8.7). */
  readonly #onkeydown = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") this.cancel();
  };

  readonly #onscroll = (): void => {
    if (this.#active === null) return;
    this.#active.stale = true;
    this.#active.moved = true;
  };

  readonly #onblur = (): void => this.cancel();

  #start(pending: Pending, point: Point): void {
    const { node, options } = pending;
    this.#pending = null;
    const kind = options.source.kind;
    const zones = [...this.#zones].filter(
      (zone) => zone.options.accepts.includes(kind) && zone.node.isConnected,
    );
    const scrollers = [...this.#scrollers].filter((s) => s.node.isConnected);

    const shown =
      (options.ghost === undefined
        ? node
        : node.querySelector<HTMLElement>(options.ghost)) ?? node;
    const rect = shown.getBoundingClientRect();
    const host = node.closest<HTMLElement>(HOST_SELECTOR) ?? document.body;
    const layer = document.createElement("div");
    layer.className = "drag-layer";
    layer.setAttribute("aria-hidden", "true");
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.append(inertCopy(shown));
    const indicator = document.createElement("div");
    indicator.className = "drag-indicator";
    indicator.hidden = true;
    layer.append(indicator, ghost);
    host.append(layer);

    // Captured only now, not on pointerdown: a capture there would send a plain click to the dragged
    // element instead of the link or button pressed.
    try {
      node.setPointerCapture(pending.pointerId);
    } catch {
      // The pointer is already gone; its pointerup or pointercancel ends the drag.
    }
    node.classList.add("drag-source");
    document.documentElement.classList.add("dragging");
    window.getSelection()?.removeAllRanges();
    window.addEventListener("keydown", this.#onkeydown, true);
    window.addEventListener("blur", this.#onblur);
    document.addEventListener("scroll", this.#onscroll, {
      capture: true,
      passive: true,
    });

    const active: Active = {
      node,
      source: options.source,
      pointerId: pending.pointerId,
      start: pending.start,
      point,
      zones,
      zoneBoxes: [],
      measured: new Map(),
      scrollers,
      scrollerBoxes: [],
      stale: true,
      moved: true,
      layer,
      ghost,
      indicator,
      over: null,
      frame: 0,
    };
    this.#active = active;
    this.#frame(active);
  }

  /** One animation frame of a drag: auto-scroll, then draw the ghost and the line if anything moved. */
  #frame(active: Active): void {
    if (this.#active !== active) return;
    this.#refresh(active);
    for (const [i, scroller] of active.scrollers.entries()) {
      const box = active.scrollerBoxes[i];
      if (box === undefined) continue;
      const vertical = scroller.options.axis === "vertical";
      const step = autoScrollStep(
        box,
        active.point,
        scroller.options.axis,
        AUTO_SCROLL_EDGE_PX,
        AUTO_SCROLL_MAX_SPEED_PX,
      );
      if (step === 0) continue;
      const { node } = scroller;
      const before = vertical ? node.scrollTop : node.scrollLeft;
      if (vertical) node.scrollTop = before + step;
      else node.scrollLeft = before + step;
      if ((vertical ? node.scrollTop : node.scrollLeft) !== before) {
        active.stale = true;
        active.moved = true;
      }
    }
    if (active.moved) {
      active.moved = false;
      this.#refresh(active);
      this.#draw(active);
    }
    active.frame = requestAnimationFrame(() => this.#frame(active));
  }

  /** Measures again what a scroll made stale: the zones and scrollers now, a zone's items when next needed. */
  #refresh(active: Active): void {
    if (!active.stale) return;
    active.stale = false;
    active.zoneBoxes = active.zones.map((zone) =>
      toBox(zone.node.getBoundingClientRect()),
    );
    active.scrollerBoxes = active.scrollers.map((scroller) =>
      toBox(scroller.node.getBoundingClientRect()),
    );
    active.measured.clear();
  }

  #measure(active: Active, zone: Zone): Measured {
    const cached = active.measured.get(zone);
    if (cached !== undefined) return cached;
    const container =
      (zone.options.items === undefined
        ? zone.node
        : zone.node.querySelector<HTMLElement>(zone.options.items)) ??
      zone.node;
    const items = [...container.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.hasAttribute(ID_ATTRIBUTE),
    );
    const measured: Measured = {
      container: toBox(container.getBoundingClientRect()),
      ids: items.map((item) => item.getAttribute(ID_ATTRIBUTE) ?? ""),
      boxes: items.map((item) => toBox(item.getBoundingClientRect())),
    };
    active.measured.set(zone, measured);
    return measured;
  }

  /** Finds the zone and gap under the pointer, from the cached rectangles. */
  #locate(active: Active): void {
    this.#refresh(active);
    const zone = active.zones[zoneAt(active.zoneBoxes, active.point)];
    if (zone === undefined) {
      active.over = null;
      return;
    }
    const { boxes } = this.#measure(active, zone);
    active.over = {
      zone,
      index: insertionIndex(boxes, active.point, zone.options.axis),
    };
  }

  #draw(active: Active): void {
    const dx = active.point.x - active.start.x;
    const dy = active.point.y - active.start.y;
    active.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    this.#locate(active);
    const { indicator, over } = active;
    if (over === null) {
      indicator.hidden = true;
      return;
    }
    const { container, boxes } = this.#measure(active, over.zone);
    const line = indicatorBox(
      container,
      boxes,
      over.index,
      over.zone.options.axis,
      INDICATOR_THICKNESS_PX,
    );
    indicator.hidden = false;
    indicator.style.left = `${line.left}px`;
    indicator.style.top = `${line.top}px`;
    indicator.style.width = `${line.right - line.left}px`;
    indicator.style.height = `${line.bottom - line.top}px`;
  }

  #end(): void {
    const active = this.#active;
    if (active === null) return;
    this.#active = null;
    cancelAnimationFrame(active.frame);
    active.layer.remove();
    active.node.classList.remove("drag-source");
    document.documentElement.classList.remove("dragging");
    if (active.node.hasPointerCapture(active.pointerId))
      active.node.releasePointerCapture(active.pointerId);
    window.removeEventListener("keydown", this.#onkeydown, true);
    window.removeEventListener("blur", this.#onblur);
    document.removeEventListener("scroll", this.#onscroll, { capture: true });
    this.#clearPending();
  }
}

/** The click the browser fires after a drag's pointerup must not open a link or a Board. */
function suppressNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true));
}
