/**
 * The first of `answers`, in their own order, that isn't undefined, or undefined when none is. One that takes
 * longer than `patienceMs` is passed over for any that has answered.
 */
export function firstInOrder<T>(
  answers: readonly Promise<T | undefined>[],
  patienceMs: number,
): Promise<T | undefined> {
  return new Promise((resolve) => {
    const settled = new Map<number, T | undefined>();
    let isPatient = true;
    const check = () => {
      for (const index of answers.keys()) {
        if (!settled.has(index) && isPatient) return;
        const value = settled.get(index);
        if (value !== undefined) return resolve(value);
      }
      if (settled.size === answers.length) resolve(undefined);
    };
    answers.forEach((answer, index) => {
      void answer.then((value) => {
        settled.set(index, value);
        check();
      });
    });
    setTimeout(() => {
      isPatient = false;
      check();
    }, patienceMs);
    check();
  });
}
