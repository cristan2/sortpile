// Test-only: a local HTTP server and a fake resolver, so fetch tests never touch the network or real DNS.
// It lives outside `src`, so nothing the server runs imports it.
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { isIP } from "node:net";
import { isPublicAddress } from "../src/net/addresses.ts";
import type {
  ResolvedAddress,
  Resolver,
  SafeFetchOptions,
} from "../src/net/safe-fetch.ts";

/** The address the test server listens on. Tests let it through the address check, as if it were public. */
export const TEST_SERVER_ADDRESS = "127.0.0.1";
/** A hostname that resolves to the test server. */
export const TEST_HOST = "public.test";

export interface TestServer {
  readonly port: number;
  /** `http://public.test:<port>`. */
  readonly origin: string;
  /** Every request received, in order. */
  readonly requests: IncomingMessage[];
  /** TCP connections accepted. */
  connections: number;
  close(): Promise<void>;
}

export async function startTestServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<TestServer> {
  const server = createServer((request, response) => {
    state.requests.push(request);
    handler(request, response);
  });
  const state: TestServer = {
    port: 0,
    origin: "",
    requests: [],
    connections: 0,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  server.on("connection", () => state.connections++);
  await new Promise<void>((resolve) =>
    server.listen(0, TEST_SERVER_ADDRESS, resolve),
  );
  const { port } = server.address() as AddressInfo;
  return Object.assign(state, { port, origin: `http://${TEST_HOST}:${port}` });
}

/** Resolves IP literals to themselves and the hostnames in `hosts` to their addresses; any other fails. */
export function fakeResolver(
  hosts: Readonly<Record<string, readonly string[]>>,
): Resolver & {
  calls: string[];
} {
  const calls: string[] = [];
  const resolve = async (
    hostname: string,
  ): Promise<readonly ResolvedAddress[]> => {
    calls.push(hostname);
    const addresses = isIP(hostname) === 0 ? hosts[hostname] : [hostname];
    if (addresses === undefined)
      throw new Error(`getaddrinfo ENOTFOUND ${hostname}`);
    return addresses.map((address) => ({
      address,
      family: isIP(address) === 6 ? 6 : 4,
    }));
  };
  return Object.assign(resolve, { calls });
}

/**
 * Options under which `public.test` reaches the test server: the test server's port is allowed, and
 * so is its address, while every other private address is still refused.
 */
export function testFetchOptions(
  server: TestServer,
  hosts: Readonly<Record<string, readonly string[]>> = {},
): SafeFetchOptions & { resolve: ReturnType<typeof fakeResolver> } {
  return {
    resolve: fakeResolver({ [TEST_HOST]: [TEST_SERVER_ADDRESS], ...hosts }),
    isAllowedAddress: (address) =>
      address === TEST_SERVER_ADDRESS || isPublicAddress(address),
    allowedPorts: new Set([80, 443, server.port]),
  };
}
