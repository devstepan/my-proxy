import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";
const bad = new BlockList();
for (const c of ["0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.0.0.0/24","192.0.2.0/24","192.88.99.0/24","192.168.0.0/16","198.18.0.0/15","198.51.100.0/24","203.0.113.0/24","224.0.0.0/3","168.63.129.16/32"]) {
	const [a, p] = c.split("/");
	bad.addSubnet(a, +p, "ipv4");
}
const global6 = new BlockList(), bad6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
for (const [a, p] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) bad6.addSubnet(a, p, "ipv6");

export function isPublic(ip) {
	if (isIP(ip) === 4) return !bad.check(ip, "ipv4");
	return isIP(ip) === 6 && global6.check(ip, "ipv6") && !bad6.check(ip, "ipv6");
}
// Wisp connects only to what this returns, so DNS rebinding cannot swap the address.
export async function safeLookup(host) {
	const all = await lookup(host, { all: true, verbatim: false });
	if (!all.length || !all.every((r) => isPublic(r.address))) throw new Error("blocked");
	return (all.find((r) => r.family === 4) || all[0]).address;
}
