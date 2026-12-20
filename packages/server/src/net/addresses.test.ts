import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./addresses.ts";

describe("isPublicAddress", () => {
  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1", // carrier-grade NAT
    "100.100.100.200", // Alibaba Cloud metadata
    "127.0.0.1",
    "127.1.2.3",
    "169.254.169.254", // cloud metadata
    "169.254.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.192",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1", // multicast
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
  ])("refuses the IPv4 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    "::",
    "::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::ffff:8.8.8.8", // even a public one: we connect to IPv4 addresses directly
    "::127.0.0.1", // IPv4-compatible loopback
    "::ffff:0:a00:1", // IPv4-translated 10.0.0.1
    "64:ff9b::a00:1", // NAT64 of 10.0.0.1
    "64:ff9b:1::a00:1", // NAT64 of 10.0.0.1, with a local prefix
    "fe80::1", // link-local
    "fe80::1%1",
    "fc00::1", // unique local
    "fd00:ec2::254", // AWS IPv6 metadata
    "fdaa::3", // fly.io's private network and its DNS
    "ff02::1", // multicast
    "2001:db8::1", // documentation
    "2001::1", // Teredo
    "2002:7f00:1::1", // 6to4 of 127.0.0.1
    "3fff::1",
  ])("refuses the IPv6 address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["8.8.8.8", "1.1.1.1", "93.184.215.14", "172.32.0.1", "100.128.0.1"])(
    "allows the public IPv4 address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each(["2606:4700:4700::1111", "2a00:1450:4001:80b::200e", "2620:fe::fe"])(
    "allows the public IPv6 address %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each(["", "localhost", "example.com", "[::1]", "127.0.0.1.", "1.2.3"])(
    "refuses %j, which is not an IP address",
    (value) => {
      expect(isPublicAddress(value)).toBe(false);
    },
  );
});
