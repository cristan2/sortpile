// Which client a request came from, for the request limits (SPEC §12.8). It is never logged or stored.
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { isIP } from "node:net";

/**
 * The header in which fly.io's proxy puts the client's address, replacing one the client sent. Anywhere
 * else anyone can send it, so `clientAddress` is for production only.
 */
export const CLIENT_ADDRESS_HEADER = "fly-client-ip";

/** An IPv4 address held in an IPv6 one, as a socket open to both gives it. */
const MAPPED_IPV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;
/** The 16-bit groups of an IPv6 address, and how many of them name the network. */
const IPV6_GROUPS = 8;
const IPV6_NETWORK_GROUPS = 4;

/**
 * The client's address, to count its requests by, in production. Without fly.io's header it is the
 * connection's own.
 */
export function clientAddress(c: Context): string {
  const address =
    c.req.header(CLIENT_ADDRESS_HEADER)?.trim() ||
    getConnInfo(c).remote.address ||
    "";
  return clientNetwork(address);
}

/**
 * `address`, or for IPv6 its /64 network: one client holds a whole /64, so a script could otherwise send
 * each request from another address and never reach a limit.
 */
export function clientNetwork(address: string): string {
  const mapped = MAPPED_IPV4.exec(address);
  if (mapped !== null) return mapped[1] as string;
  if (isIP(address) !== 6) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const groups = head === "" ? [] : head.split(":");
  if (tail !== undefined) {
    const last = tail === "" ? [] : tail.split(":");
    while (groups.length < IPV6_GROUPS - last.length) groups.push("0");
    groups.push(...last);
  }
  return `${groups
    .slice(0, IPV6_NETWORK_GROUPS)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}
