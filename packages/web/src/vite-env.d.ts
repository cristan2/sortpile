/** The build's own variables, typed for `import.meta.env`. */
interface ImportMetaEnv {
  /** Set by `npm run dev:debug` (SPEC §16.1). Read only in development: a build never holds it. */
  readonly VITE_SORTPILE_DEBUG_TOKEN?: string;
}
