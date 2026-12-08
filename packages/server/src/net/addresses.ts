// Which IP addresses the server may connect to on a user's behalf (SPEC §12.5).
import { BlockList, isIP } from "node:net";

/** IPv4 ranges that are not on the public internet, from IANA's special-purpose registry. */
const PRIVATE_V4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT (also Alibaba Cloud's metadata address)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, including the cloud metadata address 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, and broadcast
];

/** The only IPv6 range of public unicast addresses. Everything outside it (loopback, link-local,
 * unique-local, multicast, IPv4-mapped, NAT64, …) is refused. */
const GLOBAL_UNICAST_V6: readonly [string, number] = ["2000::", 3];

/** Ranges inside 2000::/3 that are still not public, or that embed an IPv4 address we can't vouch for. */
const PRIVATE_V6: readonly (readonly [string, number])[] = [
  ["2001::", 23], // IETF protocol assignments, including Teredo (2001::/32)
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4, which embeds an IPv4 address
  ["3fff::", 20], // documentation
];

const privateV4 = new BlockList();
for (const [network, prefix] of PRIVATE_V4) {
  privateV4.addSubnet(network, prefix, "ipv4");
}
const globalV6 = new BlockList();
globalV6.addSubnet(GLOBAL_UNICAST_V6[0], GLOBAL_UNICAST_V6[1], "ipv6");
const privateV6 = new BlockList();
for (const [network, prefix] of PRIVATE_V6) {
  privateV6.addSubnet(network, prefix, "ipv6");
}

/**
 * Whether `address`, an IP address without brackets, is a public one the server may connect to.
 * Anything else, including a hostname, an address with a zone id, or garbage, is not.
 */
export function isPublicAddress(address: string): boolean {
  if (address.includes("%")) return false; // A zone id only makes sense on a local link.
  switch (isIP(address)) {
    case 4:
      return !privateV4.check(address, "ipv4");
    case 6:
      return (
        globalV6.check(address, "ipv6") && !privateV6.check(address, "ipv6")
      );
    default:
      return false;
  }
}
