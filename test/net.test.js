import test from "node:test";
import assert from "node:assert";
import { isPublic, safeLookup } from "../src/net.js";
test("blocks internal addresses", async () => {
	for (const ip of ["127.0.0.1","10.1.1.1","169.254.169.254","192.168.0.1","224.0.0.1","::1","fc00::1","fe80::1","::ffff:127.0.0.1","ff02::1"]) assert.equal(isPublic(ip), false, ip);
	for (const ip of ["8.8.8.8","2606:4700::1111"]) assert.equal(isPublic(ip), true, ip);
	await assert.rejects(safeLookup("localhost"));
});
