// The failures of the Source endpoints (SPEC §4.7, §12.2): a message the web app shows as is, and the
// HTTP status it is answered with.

/** HTTP statuses of the failures, for the endpoints. */
export const STATUS = {
  badRequest: 400,
  notFound: 404,
  badGateway: 502,
  unavailable: 503,
} as const;

/** A failure whose message the web app shows as is (§4.7): what went wrong and what to do. */
export class SourceError extends Error {
  readonly status: (typeof STATUS)[keyof typeof STATUS];
  constructor(message: string, status: SourceError["status"]) {
    super(message);
    this.name = "SourceError";
    this.status = status;
  }
}
