/** Where a dialog opens that previews its changes on the Board (SPEC §7.7): never over what it changes. */

/** The least room between such a dialog and its List or Pile, or the window's edge, in px (default). */
export const DIALOG_GAP_PX = 16;

/**
 * The left edge for a dialog that would cover `target` if it were centred: on the side of it nearer the
 * window's middle, of those with room. Undefined when it can stay centred, or when neither side has room.
 */
export function leftBeside(
  target: { readonly left: number; readonly right: number },
  dialogWidth: number,
  windowWidth: number,
): number | undefined {
  const centred = (windowWidth - dialogWidth) / 2;
  if (centred >= target.right || centred + dialogWidth <= target.left)
    return undefined;
  const sides = [
    target.right + DIALOG_GAP_PX,
    target.left - DIALOG_GAP_PX - dialogWidth,
  ].filter(
    (left) =>
      left >= DIALOG_GAP_PX &&
      left + dialogWidth + DIALOG_GAP_PX <= windowWidth,
  );
  sides.sort((a, b) => Math.abs(a - centred) - Math.abs(b - centred));
  return sides[0];
}

/** Opens a modal dialog, beside the List or Pile it is rendered in when it would cover it. */
export function showBeside(dialog: HTMLDialogElement): void {
  dialog.showModal();
  const target = dialog.closest("[data-list-id], [data-pile-id]");
  if (target === null) return;
  const left = leftBeside(
    target.getBoundingClientRect(),
    dialog.offsetWidth,
    document.documentElement.clientWidth,
  );
  // The browser centres a modal dialog with auto margins, which the right one keeps doing.
  if (left !== undefined) dialog.style.marginLeft = `${left}px`;
}
