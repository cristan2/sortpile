import {
  autoScroll,
  scrollersFor,
  type MeasuredScroller,
} from "./autoscroll.ts";
import {
  DRAG_THRESHOLD_PX,
  FLICK_AUTO_SCROLL_WAIT_PX,
  INDICATOR_THICKNESS_PX,
  NO_DRAG_SELECTOR,
  TOUCH_HOLD_MS,
  TOUCH_HOLD_TOLERANCE_PX,
} from "./constants.ts";
import { extendTrail, flickSide, recentTravel, type Sample } from "./flick.ts";
import {
  clip,
  gapAt,
  indicatorBox,
  pastThreshold,
  withoutSides,
  zoneAt,
  type Axis,
  type Box,
  type Point,
} from "./geometry.ts";
import { DragLayer } from "./ghost.ts";
import {
  sourceId,
  type DragSource,
  type DragSourceKind,
  type Drop,
  type DropTarget,
  type Side,
} from "./types.ts";

export interface DraggableOptions {
  source: DragSource;
  /** A selector for the part of the element that starts a drag (a List's header); default all of it. */
  handle?: string;
  /** A selector for the part of the element the ghost copies; default all of it. */
  ghost?: string;
  /** Starts no drag while set, so that a click on it is only a click (a Placed Pile row, §7.2). */
  disabled?: boolean;
}

export interface DropzoneOptions {
  target: DropTarget;
  accepts: readonly DragSourceKind[];
  axis: Axis;
  /** A selector for the element whose children are the zone's entries; default the zone itself. */
  entries?: string;
  /**
   * A strip this wide along the zone's left and right sides belongs to the zone around it instead (see
   * `withoutSides`): a Column's sides drop a List between Columns (§8.5).
   */
  sides?: number;
  /** The zone takes a drop as a whole, with no gaps: it is outlined, not its insertion point shown (§8.3). */
  whole?: boolean;
  /** Whether it takes this source, of a kind it accepts. Asked once, as the drag begins. */
  takes?: (source: DragSource) => boolean;
}

export interface AutoscrollOptions {
  axis: Axis;
}

/** A Svelte action's return value, written out so that this module needs nothing from Svelte. */
interface ActionReturn<P> {
  update?: (options: P) => void;
  destroy?: () => void;
}

/** The attribute naming an entry's id; `draggable` sets it, and a zone's entries are the children with it. */
const ID_ATTRIBUTE = "data-drag-id";

interface Zone {
  node: HTMLElement;
  options: DropzoneOptions;
}

interface Scroller {
  node: HTMLElement;
  options: AutoscrollOptions;
}

/** A zone taking part in a drag, with its rectangles as last measured. */
interface ActiveZone {
  readonly zone: Zone;
  /** The element whose children are the entries. */
  readonly container: HTMLElement;
  box: Box;
  /** The entries, measured the first time the pointer enters the zone, and again after a scroll. */
  entries: { container: Box; ids: string[]; boxes: Box[] } | null;
}

interface Pending {
  /** The pointerdown, so that an outer draggable sees that an inner one has claimed it. */
  readonly event: PointerEvent;
  readonly node: HTMLElement;
  readonly options: DraggableOptions;
  readonly start: Point;
  /** On touch, the timer that starts the drag once the finger has rested long enough. */
  readonly hold: ReturnType<typeof setTimeout> | undefined;
}

interface Active {
  readonly node: HTMLElement;
  readonly source: DragSource;
  readonly pointerId: number;
  /** Where the pointer went down: the ghost moves by the distance from here. */
  readonly start: Point;
  point: Point;
  /** False while a finger that picked something up hasn't moved: it may only be tapping, slowly. */
  moved: boolean;
  /** The latest moves of a finger that may flick; null for what can't be flicked (§8.11). */
  trail: readonly Sample[] | null;
  readonly zones: ActiveZone[];
  readonly scrollers: MeasuredScroller[];
  readonly layer: DragLayer;
  /** Set by a scroll or a resize: every rectangle is stale. */
  stale: boolean;
  /** The zone and gap the pointer is over now, if any. */
  over: { zone: ActiveZone; gap: number } | null;
  /** The pending animation frame, or 0. */
  frame: number;
}

const toBox = (rect: DOMRect): Box => ({
  left: rect.left,
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom,
});

/**
 * Where a zone takes the pointer: its element's box, less its sides if it gives them away, and only the
 * part that shows through the scrollers holding it, so that a Column scrolled out of the Board's view, say
 * under the Piles panel, takes no drop there (§8.7).
 */
function zoneBox(zone: Zone, scrollers: readonly MeasuredScroller[]): Box {
  const box = toBox(zone.node.getBoundingClientRect());
  const sides = zone.options.sides;
  let shown = sides === undefined ? box : withoutSides(box, sides);
  for (const scroller of scrollers) {
    if (scroller.node !== zone.node && scroller.node.contains(zone.node))
      shown = clip(shown, scroller.box);
  }
  return shown;
}

/**
 * The drag module of SPEC §8, on pointer events with no library (ADR 0005). Components register through
 * three actions: `draggable` on what can be dragged, `dropzone` on where it can be dropped, and
 * `autoscroll` on what scrolls during a drag. A drop on a zone calls `ondrop` once; nothing else here
 * touches app state, so a drag re-renders nothing (§8.8): only the ghost and the insertion line move.
 *
 * Positions come from rectangles measured when the drag starts (a zone's entries only when the pointer
 * first enters it) and measured again only after a scroll or a resize, never on each pointer move. Work
 * runs in animation frames, scheduled by a move, a scroll or an auto-scroll still under way.
 *
 * A mouse or pen starts a drag by moving past the threshold; a finger by resting on the element first,
 * after which its moves no longer scroll the page. A finger can also flick a Card or an Item, which calls
 * `onflick` instead of `ondrop` (§8.11).
 */
export class DragController {
  readonly #ondrop: (drop: Drop) => void;
  readonly #canDrag: (source: DragSource) => boolean;
  readonly #onflick: (node: HTMLElement, side: Side) => void;
  readonly #zones = new Set<Zone>();
  readonly #scrollers = new Set<Scroller>();
  #pending: Pending | null = null;
  #active: Active | null = null;
  /** What waits for the drag to end: work that would move what the drag measured. */
  #afterDrag: (() => void)[] = [];

  /**
   * `canDrag` is asked as a drag is about to begin, so that what it depends on costs each draggable nothing.
   * `onflick` gets the flicked Card or Pile row.
   */
  constructor(
    ondrop: (drop: Drop) => void,
    canDrag: (source: DragSource) => boolean,
    onflick: (node: HTMLElement, side: Side) => void,
  ) {
    this.#ondrop = ondrop;
    this.#canDrag = canDrag;
    this.#onflick = onflick;
  }

  /** Whether a drag is in progress (past the threshold or the hold). */
  get dragging(): boolean {
    return this.#active !== null;
  }

  /**
   * Runs `run` once no drag is in progress: now, or when the drag ends, however it ends. For work that
   * would move the zones a drag measured, such as laying out a Column's Lists again (§8.8).
   */
  afterDrag(run: () => void): void {
    if (this.#active === null) run();
    else if (!this.#afterDrag.includes(run)) this.#afterDrag.push(run);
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
    // Once a touch drag has started, the finger's moves must not scroll; on the element itself, so the
    // browser knows from the touch's start that it has to ask.
    const ontouchmove = (event: TouchEvent) => {
      if (this.#active?.node === node) event.preventDefault();
    };
    node.addEventListener("pointerdown", onpointerdown);
    node.addEventListener("dragstart", ondragstart);
    node.addEventListener("touchmove", ontouchmove, { passive: false });
    return {
      update: (next) => {
        options = next;
        node.setAttribute(ID_ATTRIBUTE, sourceId(options.source));
      },
      destroy: () => {
        node.removeEventListener("pointerdown", onpointerdown);
        node.removeEventListener("dragstart", ondragstart);
        node.removeEventListener("touchmove", ontouchmove);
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

  /** Measures again, if a drag is in progress: something other than the drag has changed the page. */
  remeasure(): void {
    this.#onlayout();
  }

  /** Ends a drag with no change (§8.7). */
  cancel(): void {
    this.#clearPending();
    this.#end();
  }

  destroy(): void {
    this.cancel();
    this.#zones.clear();
    this.#scrollers.clear();
  }

  // The pointer state machine: idle → pending (pressed) → active (dragging) → idle.

  #down(event: PointerEvent, node: HTMLElement, options: DraggableOptions) {
    // An inner draggable (nearer the target) has claimed it already.
    if (this.#active !== null || this.#pending?.event === event) return;
    if (event.button !== 0 || !event.isPrimary || options.disabled === true)
      return;
    if (!this.#canDrag(options.source)) return;
    const target = event.target as Element;
    const blocker = target.closest(NO_DRAG_SELECTOR);
    if (blocker !== null && node.contains(blocker)) return;
    if (options.handle !== undefined) {
      const handle = target.closest(options.handle);
      if (handle === null || !node.contains(handle)) return;
    }
    this.#clearPending();
    const start = { x: event.clientX, y: event.clientY };
    const hold =
      event.pointerType === "touch"
        ? setTimeout(() => {
            const pending = this.#pending;
            if (pending?.event === event) this.#start(pending, start);
          }, TOUCH_HOLD_MS)
        : undefined;
    this.#pending = { event, node, options, start, hold };
    window.addEventListener("pointermove", this.#onmove, true);
    window.addEventListener("pointerup", this.#onup, true);
    window.addEventListener("pointercancel", this.#oncancel, true);
  }

  #clearPending(): void {
    if (this.#pending === null) return;
    clearTimeout(this.#pending.hold);
    this.#pending = null;
    if (this.#active === null) this.#removePointerListeners();
  }

  #removePointerListeners(): void {
    window.removeEventListener("pointermove", this.#onmove, true);
    window.removeEventListener("pointerup", this.#onup, true);
    window.removeEventListener("pointercancel", this.#oncancel, true);
  }

  readonly #onmove = (event: PointerEvent): void => {
    const pending = this.#pending;
    if (pending !== null && event.pointerId === pending.event.pointerId) {
      const point = { x: event.clientX, y: event.clientY };
      if (pending.hold !== undefined) {
        // A finger that moves before the hold is over is scrolling.
        if (pastThreshold(pending.start, point, TOUCH_HOLD_TOLERANCE_PX))
          this.#clearPending();
      } else if ((event.buttons & 1) === 0) {
        // The button came up where no pointerup reached the page, such as outside the window.
        this.#clearPending();
      } else if (pastThreshold(pending.start, point, DRAG_THRESHOLD_PX)) {
        this.#start(pending, point);
      }
      return;
    }
    const active = this.#active;
    if (active === null || event.pointerId !== active.pointerId) return;
    this.#follow(active, event);
    this.#schedule(active);
  };

  /** Takes in where the pointer is now. */
  #follow(active: Active, event: PointerEvent): void {
    active.point = { x: event.clientX, y: event.clientY };
    active.moved ||= pastThreshold(
      active.start,
      active.point,
      TOUCH_HOLD_TOLERANCE_PX,
    );
    if (active.trail !== null)
      active.trail = extendTrail(active.trail, {
        ...active.point,
        time: event.timeStamp,
      });
  }

  readonly #onup = (event: PointerEvent): void => {
    const active = this.#active;
    if (active === null) {
      if (event.pointerId === this.#pending?.event.pointerId)
        this.#clearPending();
      return;
    }
    if (event.pointerId !== active.pointerId) return;
    this.#follow(active, event);
    if (!active.moved) {
      // A slow tap: the click that follows opens a link or presses a button, as after any tap.
      this.#end();
      return;
    }
    const side =
      active.trail === null ? null : flickSide(active.trail, event.timeStamp);
    if (side !== null) {
      // Whatever is under the finger.
      this.#end();
      suppressNextClick();
      this.#onflick(active.node, side);
      return;
    }
    this.#locate(active);
    const over = active.over;
    const drop: Drop | null =
      over === null
        ? null
        : {
            source: active.source,
            target: over.zone.zone.options.target,
            gap: over.gap,
            shownIds: this.#entries(over.zone).ids,
          };
    this.#end();
    suppressNextClick();
    if (drop !== null) this.#ondrop(drop);
  };

  readonly #oncancel = (event: PointerEvent): void => {
    const id = this.#active?.pointerId ?? this.#pending?.event.pointerId;
    if (event.pointerId === id) this.cancel();
  };

  /** During a drag, keys do nothing but Esc, which cancels (§7.5, §8.7). */
  readonly #onkeydown = (event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key !== "Escape") return;
    this.cancel();
    suppressReleaseClick();
  };

  /** A scroll or a resize moves what the cached rectangles describe. */
  readonly #onlayout = (): void => {
    const active = this.#active;
    if (active === null) return;
    active.stale = true;
    this.#schedule(active);
  };

  readonly #onblur = (): void => this.cancel();

  /** A finger's long press would open the context menu over the drag. */
  readonly #oncontextmenu = (event: Event): void => event.preventDefault();

  #start(pending: Pending, point: Point): void {
    const { node, options } = pending;
    const kind = options.source.kind;
    const zones: ActiveZone[] = [...this.#zones]
      .filter(
        ({ node, options: { accepts, takes } }) =>
          accepts.includes(kind) &&
          // A hidden one would count as a point at the window's corner.
          node.getClientRects().length > 0 &&
          takes?.(options.source) !== false,
      )
      .map((zone) => ({
        zone,
        container:
          (zone.options.entries === undefined
            ? null
            : zone.node.querySelector<HTMLElement>(zone.options.entries)) ??
          zone.node,
        box: toBox(zone.node.getBoundingClientRect()),
        entries: null,
      }));
    const scrollers = scrollersFor(
      // One with no box scrolls nothing, as the Piles' with `display: contents` off a phone.
      [...this.#scrollers].filter(
        ({ node }) => node.isConnected && node.getClientRects().length > 0,
      ),
      zones.map((zone) => zone.container),
      (scroller, container) => scroller.node.contains(container),
    ).map(({ node, options }) => ({
      node,
      axis: options.axis,
      box: toBox(node.getBoundingClientRect()),
    }));
    for (const zone of zones) zone.box = zoneBox(zone.zone, scrollers);
    const shown =
      (options.ghost === undefined
        ? null
        : node.querySelector<HTMLElement>(options.ghost)) ?? node;

    this.#pending = null;
    clearTimeout(pending.hold);
    const touch = pending.hold !== undefined;
    const active: Active = {
      node,
      source: options.source,
      pointerId: pending.event.pointerId,
      start: pending.start,
      point,
      moved: !touch,
      trail:
        touch && (kind === "card" || kind === "item")
          ? [{ ...point, time: performance.now() }]
          : null,
      zones,
      scrollers,
      layer: new DragLayer(node, shown),
      stale: false,
      over: null,
      frame: 0,
    };
    this.#active = active;

    // Captured only now, not on pointerdown: a capture there would send a plain click to the dragged
    // element instead of the link or button pressed.
    try {
      node.setPointerCapture(active.pointerId);
    } catch {
      // The pointer is already gone; its pointerup or pointercancel ends the drag.
    }
    node.classList.add("drag-source");
    document.documentElement.classList.add("dragging");
    window.getSelection()?.removeAllRanges();
    window.addEventListener("keydown", this.#onkeydown, true);
    window.addEventListener("blur", this.#onblur);
    window.addEventListener("resize", this.#onlayout);
    window.addEventListener("contextmenu", this.#oncontextmenu, true);
    document.addEventListener("scroll", this.#onlayout, {
      capture: true,
      passive: true,
    });
    this.#schedule(active);
  }

  #schedule(active: Active): void {
    if (active.frame === 0)
      active.frame = requestAnimationFrame(() => this.#frame(active));
  }

  /** One animation frame: auto-scroll, measure again if anything moved, draw the ghost and the line. */
  #frame(active: Active): void {
    active.frame = 0;
    if (this.#active !== active) return;
    // Steps from the boxes as they were, so a frame measures at most once.
    if (this.#movingSideways(active)) {
      // A finger that then stops sends no more moves, and the scroll must start all the same.
      this.#schedule(active);
    } else if (active.moved && autoScroll(active.scrollers, active.point)) {
      active.stale = true;
      // Keep scrolling while the pointer rests near the edge.
      this.#schedule(active);
    }
    const { x, y } = active.point;
    active.layer.moveGhost(x - active.start.x, y - active.start.y);
    this.#locate(active);
    const over = active.over;
    if (over === null) {
      active.layer.showLine(null);
      return;
    }
    if (over.zone.zone.options.whole === true) {
      active.layer.showOutline(over.zone.box);
      return;
    }
    const { container, boxes } = this.#entries(over.zone);
    active.layer.showLine(
      indicatorBox(
        container,
        boxes,
        over.gap,
        over.zone.zone.options.axis,
        INDICATOR_THICKNESS_PX,
      ),
    );
  }

  /**
   * Whether the finger is on its way sideways, perhaps in a flick, which must leave the Board where it is
   * scrolled (§8.11): auto-scroll waits until it all but rests.
   */
  #movingSideways({ moved, trail }: Active): boolean {
    return (
      moved &&
      trail !== null &&
      Math.abs(recentTravel(trail, performance.now()).x) >=
        FLICK_AUTO_SCROLL_WAIT_PX
    );
  }

  /** Measures again what a scroll or resize made stale: the zones and scrollers now, entries when needed. */
  #refresh(active: Active): void {
    if (!active.stale) return;
    active.stale = false;
    for (const scroller of active.scrollers)
      scroller.box = toBox(scroller.node.getBoundingClientRect());
    for (const zone of active.zones) {
      zone.box = zoneBox(zone.zone, active.scrollers);
      zone.entries = null;
    }
  }

  #entries(zone: ActiveZone): NonNullable<ActiveZone["entries"]> {
    if (zone.entries !== null) return zone.entries;
    if (zone.zone.options.whole === true)
      return (zone.entries = { container: zone.box, ids: [], boxes: [] });
    const children = [...zone.container.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.hasAttribute(ID_ATTRIBUTE),
    );
    // An element with `display: contents`, as the Piles panel's, has no box: its zone's stands in for it.
    const measured =
      zone.container.getClientRects().length > 0
        ? zone.container
        : zone.zone.node;
    zone.entries = {
      container: toBox(measured.getBoundingClientRect()),
      ids: children.map((child) => child.getAttribute(ID_ATTRIBUTE) ?? ""),
      boxes: children.map((child) => toBox(child.getBoundingClientRect())),
    };
    return zone.entries;
  }

  /** Finds the zone and gap under the pointer, from the cached rectangles. */
  #locate(active: Active): void {
    this.#refresh(active);
    const zone = zoneAt(active.zones, active.point);
    active.over =
      zone === undefined
        ? null
        : {
            zone,
            gap: gapAt(
              this.#entries(zone).boxes,
              active.point,
              zone.zone.options.axis,
            ),
          };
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
    window.removeEventListener("resize", this.#onlayout);
    window.removeEventListener("contextmenu", this.#oncontextmenu, true);
    document.removeEventListener("scroll", this.#onlayout, { capture: true });
    if (this.#pending === null) this.#removePointerListeners();
    const waiting = this.#afterDrag;
    this.#afterDrag = [];
    for (const run of waiting) run();
  }
}

/**
 * After Esc the button is still down, and letting go over what was pressed would click it: that click must
 * change nothing either (§8.7). A new press means that the release never reached the page.
 */
function suppressReleaseClick(): void {
  const stop = () => {
    window.removeEventListener("pointerup", onup, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  const onup = () => {
    stop();
    suppressNextClick();
  };
  window.addEventListener("pointerup", onup, true);
  window.addEventListener("pointerdown", stop, true);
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
