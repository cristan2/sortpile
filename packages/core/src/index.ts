/** The domain model and its operations, shared by `web` and `server`. */

/** The app's version, the newest in `CHANGELOG.md`. Only a release changes it (SPEC §12.9). */
export const version = "0.1.0";

export * from "./model/types.ts";
export * from "./model/state.ts";
export * from "./model/ids.ts";
export * from "./model/item.ts";
export { equalData } from "./model/equal.ts";
export * from "./model/catalog.ts";
export * from "./model/isbn.ts";
export * from "./model/countries.ts";
export * from "./model/currencies.ts";
export * from "./model/price.ts";
export * from "./model/rating.ts";
export * from "./model/completion-time.ts";
export * from "./model/runtime.ts";
export * from "./model/card-color.ts";
export * from "./model/tags.ts";
export * from "./model/page-type.ts";
export * from "./model/type-labels.ts";
export * from "./model/duplicates.ts";
export * from "./model/columns.ts";
export * from "./model/pile-order.ts";
export * from "./model/placement.ts";
export { textMatcher } from "./filter/text.ts";
export * from "./filter/filter.ts";
export { sortItems } from "./filter/sort.ts";
export * from "./ops/operation.ts";
export * from "./ops/errors.ts";
export { NEVER_FETCHED } from "./ops/sources.ts";
export { pageOutcome, type PageItem, type PageOutcome } from "./ops/pages.ts";
export { apply, type ApplyResult } from "./ops/apply.ts";
export { History, HISTORY_LIMIT } from "./ops/history.ts";
export { MAX_NAME_LENGTH } from "./ops/helpers.ts";
export {
  defaultIncludePrices,
  offersIncludePrices,
  type NewManualPrice,
} from "./ops/itemOptions.ts";
export * from "./storage/storage.ts";
export { changesOf } from "./storage/changes.ts";
export * from "./storage/schema.ts";
export { MemoryStorage } from "./storage/memory.ts";
export { BackupError, NewerBackupError } from "./backup/errors.ts";
export { copyIdOf, fromBackup, toBackup } from "./backup/backup.ts";
export { exportMarkdown, exportText } from "./export/export.ts";
export * from "./share/copy.ts";
export { readSharedCopy, SharedCopyError } from "./share/read.ts";
export {
  GENERIC_KEY_PREFIX,
  IGDB_GAME_KEY_PREFIX,
  isGenericKey,
  normalizeUrl,
  withoutTracking,
  urlOfGenericKey,
  urlOfGogSlugKey,
  isGogSlugKey,
  isGogProductKey,
  gogPackGameUrl,
  gogGameUrl,
  GOG_PRODUCT_KEY_PREFIX,
  GOODREADS_BOOK_KEY_PREFIX,
  OPEN_LIBRARY_EDITION_KEY_PREFIX,
  OPEN_LIBRARY_ISBN_KEY_PREFIX,
  OPEN_LIBRARY_WORK_KEY_PREFIX,
} from "./urls/normalize.ts";
export { isHttpProtocol, siteOfHost } from "./urls/http.ts";
export { SITE_NAMES, siteNameOfUrl } from "./urls/sites.ts";
export {
  MAX_IMAGE_URL_LENGTH,
  MAX_TITLE_LENGTH,
  previewOfPage,
  skuOfPage,
  type PageFacts,
} from "./page/page.ts";
export * from "./api/catalog.ts";
export * from "./api/completion-times.ts";
export * from "./api/inspect.ts";
export * from "./api/itad.ts";
export * from "./api/landing.ts";
export * from "./api/letterboxd.ts";
export * from "./api/pages.ts";
export * from "./api/previews.ts";
export * from "./api/session.ts";
export * from "./api/shares.ts";
export * from "./api/steam.ts";
export * from "./api/gog.ts";
export * from "./api/open-library.ts";
export * from "./sources/rows.ts";
