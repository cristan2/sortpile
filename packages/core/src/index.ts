/** The domain model and its operations, shared by `web` and `server`. */
export const version = "0.0.0";

export * from "./model/types.ts";
export * from "./model/state.ts";
export * from "./model/ids.ts";
export * from "./model/item.ts";
export * from "./ops/operation.ts";
export * from "./ops/errors.ts";
export { apply, type ApplyResult } from "./ops/apply.ts";
export { MAX_NAME_LENGTH, removeItemIfInNoPile } from "./ops/helpers.ts";
export { Transaction } from "./ops/transaction.ts";
