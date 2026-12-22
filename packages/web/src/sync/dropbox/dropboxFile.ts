import type { RemoteFile, RemoteText } from "../remoteFile.ts";
import {
  DROPBOX_TIMEOUT_MS,
  DROPBOX_TRANSFER_TIMEOUT_MS,
  DropboxError,
  fieldsOf,
  post,
  RefusedTokenError,
  unexpected,
  type Answer,
  type FetchFn,
} from "./http.ts";
import { renewAccess } from "./signIn.ts";

/** The synced copy's place in sortpile's own folder, which is all the token reaches (§17.1.2). */
export const SYNCED_COPY_PATH = "/sortpile.json";

const METADATA_URL = "https://api.dropboxapi.com/2/files/get_metadata";
const DOWNLOAD_URL = "https://content.dropboxapi.com/2/files/download";
const UPLOAD_URL = "https://content.dropboxapi.com/2/files/upload";

const OK = 200;
const UNAUTHORIZED = 401;
/** What Dropbox answers for an error of the endpoint itself, such as a missing file. */
const ENDPOINT_ERROR = 409;

function failedWith(answer: Answer, summary: string): boolean {
  return (
    answer.status === ENDPOINT_ERROR &&
    String(fieldsOf(answer.text)["error_summary"]).startsWith(summary)
  );
}

/** The revision in a file's metadata. */
function revisionIn(metadata: string | null): string {
  const { rev } = fieldsOf(metadata);
  if (typeof rev !== "string")
    throw new DropboxError("Dropbox gave no revision of the synced copy");
  return rev;
}

/** The synced copy in the user's Dropbox (§17.1.2), through Dropbox's HTTP API. Its revision is the `rev`. */
export class DropboxFile implements RemoteFile {
  readonly #refreshToken: string;
  readonly #fetch: FetchFn;
  #accessToken: string | undefined;

  /** `accessToken` is one just given by the sign-in, if any. */
  constructor(refreshToken: string, fetchFn: FetchFn, accessToken?: string) {
    this.#refreshToken = refreshToken;
    this.#fetch = fetchFn;
    this.#accessToken = accessToken;
  }

  async revision(): Promise<string | null> {
    const answer = await this.#call(METADATA_URL, {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: SYNCED_COPY_PATH }),
    });
    if (failedWith(answer, "path/not_found")) return null;
    if (answer.status !== OK) throw unexpected(answer);
    return revisionIn(answer.text);
  }

  async download(): Promise<RemoteText | null> {
    const answer = await this.#call(
      DOWNLOAD_URL,
      { headers: { "dropbox-api-arg": `{"path":"${SYNCED_COPY_PATH}"}` } },
      DROPBOX_TRANSFER_TIMEOUT_MS,
    );
    if (failedWith(answer, "path/not_found")) return null;
    if (answer.status !== OK) throw unexpected(answer);
    const revision = revisionIn(answer.headers.get("dropbox-api-result"));
    return { text: answer.text, revision };
  }

  async upload(
    text: string,
    expected: string | null,
  ): Promise<{ readonly revision: string } | "changed"> {
    const answer = await this.#call(
      UPLOAD_URL,
      {
        headers: {
          "content-type": "application/octet-stream",
          "dropbox-api-arg": JSON.stringify({
            path: SYNCED_COPY_PATH,
            mode:
              expected === null
                ? { ".tag": "add" }
                : { ".tag": "update", update: expected },
            autorename: false,
            // Without it, a file deleted since, or one with the same content, would be no conflict.
            strict_conflict: true,
            // No notification on the user's devices each time.
            mute: true,
          }),
        },
        body: text,
      },
      DROPBOX_TRANSFER_TIMEOUT_MS,
    );
    if (failedWith(answer, "path/conflict")) return "changed";
    if (answer.status !== OK) throw unexpected(answer);
    return { revision: revisionIn(answer.text) };
  }

  /** Posts with an access token, and once more with a new one when it has expired. */
  async #call(
    url: string,
    { headers, body }: { headers: Record<string, string>; body?: string },
    timeoutMs: number = DROPBOX_TIMEOUT_MS,
  ): Promise<Answer> {
    const send = (accessToken: string) =>
      post(
        this.#fetch,
        url,
        {
          headers: { ...headers, authorization: `Bearer ${accessToken}` },
          ...(body === undefined ? {} : { body }),
        },
        timeoutMs,
      );
    if (this.#accessToken !== undefined) {
      const answer = await send(this.#accessToken);
      if (answer.status !== UNAUTHORIZED) return answer;
    }
    this.#accessToken = await renewAccess(this.#refreshToken, this.#fetch);
    const answer = await send(this.#accessToken);
    if (answer.status === UNAUTHORIZED) throw new RefusedTokenError();
    return answer;
  }
}
