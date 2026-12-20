/** The dev server most tests use: a port of its own, so a running `npm run dev` is left alone. */
export const DEV_PORT = 4173;
/** The real server with the built web app, for what the dev server changes, such as adding its own scripts. */
export const BUILT_PORT = 4174;
/** The same server with access control on, and the password as its only way in. */
export const GATED_PORT = 4175;
