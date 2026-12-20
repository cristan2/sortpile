import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  clientAddress,
  clientNetwork,
  CLIENT_ADDRESS_HEADER,
} from "./client-address.ts";

describe("clientNetwork", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2::6", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["2001:db8:0000:0::1", "2001:db8:0:0::/64"],
  ])("names %s as %s", (address, network) => {
    expect(clientNetwork(address)).toBe(network);
  });
});

describe("clientAddress", () => {
  const app = new Hono().get("/", (c) => c.text(clientAddress(c)));
  /** What the Node server passes of a connection. */
  const connection = {
    incoming: { socket: { remoteAddress: "::ffff:198.51.100.4" } },
  };

  it("takes fly.io's header, and the connection's address without it", async () => {
    const headers = { [CLIENT_ADDRESS_HEADER]: "203.0.113.7" };
    const flown = await app.request("/", { headers }, connection);
    expect(await flown.text()).toBe("203.0.113.7");
    const direct = await app.request("/", {}, connection);
    expect(await direct.text()).toBe("198.51.100.4");
  });
});
