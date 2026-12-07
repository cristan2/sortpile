/**
 * The marks that bound the render budget of SPEC §14.1: from the data being loaded to the Board on
 * screen. The performance test (`e2e/performance.test.ts`) measures between them. Only development
 * builds set them: `main.ts` gates each behind `import.meta.env.DEV`.
 */
export const DATA_LOADED_MARK = "sortpile:data-loaded";
export const BOARD_RENDERED_MARK = "sortpile:board-rendered";

/**
 * Marks "Board rendered" once the frame holding what was just mounted has been drawn: the task queued
 * from an animation frame runs after that frame's style, layout and paint.
 */
export function markBoardRendered(): void {
  requestAnimationFrame(() =>
    setTimeout(() => performance.mark(BOARD_RENDERED_MARK)),
  );
}
