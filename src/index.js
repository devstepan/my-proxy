import { createServer } from "node:http";
import { fileURLToPath } from "url";
import { hostname } from "node:os";
import { server as wisp, logging } from "@mercuryworkshop/wisp-js/server";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { safeLookup } from "./net.js";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";

import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { libcurlPath } from "@mercuryworkshop/libcurl-transport";
import { baremuxPath } from "@mercuryworkshop/bare-mux/node";

const publicPath = fileURLToPath(new URL("../public/", import.meta.url));

// Wisp Configuration: Refer to the documentation at https://www.npmjs.com/package/@mercuryworkshop/wisp-js

logging.set_level(logging.NONE);
const env = process.env;
const num = (v, d) => Number(v) > 0 ? Number(v) : d;
const own = env.RENDER_EXTERNAL_HOSTNAME;
Object.assign(wisp.options, {
	allow_udp_streams: false,
	allow_direct_ip: false,
	port_whitelist: [80, 443],
	hostname_blacklist: own ? [new RegExp(`^${own.replaceAll(".", "\\.")}\\.?$`, "i")] : null,
	dns_method: safeLookup,
	stream_limit_total: num(env.MAX_STREAMS, 128),
});

const password = env.ACCESS_PASSWORD;
const token = password && createHmac("sha256", password).update("session").digest("hex");
const equal = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
const authed = (req) => !token || equal(/(?:^|; )auth=([a-f0-9]+)/.exec(req.headers.cookie || "")?.[1] || "", token);
const ipOf = (req) => (env.RENDER && req.headers["x-forwarded-for"]?.split(",")[0].trim()) || req.socket.remoteAddress;

const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
const limited = (key, max) => {
	hits.set(key, (hits.get(key) || 0) + 1);
	return hits.get(key) > max;
};
const open = new Map();
let total = 0;

const fastify = Fastify({
	serverFactory: (handler) => {
		return createServer()
			.on("request", (req, res) => {
				res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
				res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
				handler(req, res);
			})
			.on("upgrade", (req, socket, head) => {
				const ip = ipOf(req);
				let sameOrigin = false;
				try {
					sameOrigin = new URL(req.headers.origin).host === req.headers.host;
				} catch {
					// missing or malformed Origin
				}
				socket.on("error", () => socket.destroy());
				if (req.url !== "/wisp/" || !sameOrigin || !authed(req)) return socket.destroy();
				if (limited("ws " + ip, num(env.WS_PER_MINUTE, 60)) || (open.get(ip) || 0) >= num(env.MAX_CONN_PER_IP, 8) || total >= num(env.MAX_CONN, 100)) return socket.destroy();
				total++;
				open.set(ip, (open.get(ip) || 0) + 1);
				socket.once("close", () => {
					total--;
					open.set(ip, open.get(ip) - 1);
					if (!open.get(ip)) open.delete(ip);
				});
				wisp.routeRequest(req, socket, head);
			});
	},
});

fastify.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 2048 }, (req, body, done) => done(null, new URLSearchParams(body)));
fastify.addHook("onRequest", async (req, reply) => {
	const path = req.url.split("?")[0];
	if (path === "/healthz") return;
	if (limited("http " + ipOf(req.raw), num(env.HTTP_PER_MINUTE, 600))) return reply.code(429).send("Слишком много запросов");
	if (!authed(req.raw) && !["/login", "/login.html", "/style.css", "/legal.html"].includes(path)) return reply.redirect("/login.html");
});
fastify.get("/healthz", async () => ({ status: "ok" }));
fastify.get("/config.json", async () => ({ name: env.SITE_NAME || "Proxy", source: env.SOURCE_URL || "" }));
fastify.post("/login", async (req, reply) => {
	if (limited("login " + ipOf(req.raw), 8)) return reply.code(429).send("Подождите минуту");
	if (!token || !equal(req.body?.get("password") || "", password)) return reply.redirect("/login.html#wrong", 303);
	const secure = env.RENDER ? "; Secure" : "";
	return reply.header("set-cookie", `auth=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secure}`).redirect("/", 303);
});

fastify.register(fastifyStatic, {
	root: publicPath,
	decorateReply: true,
});

fastify.register(fastifyStatic, {
	root: scramjetPath,
	prefix: "/scram/",
	decorateReply: false,
});

fastify.register(fastifyStatic, {
	root: libcurlPath,
	prefix: "/libcurl/",
	decorateReply: false,
});

fastify.register(fastifyStatic, {
	root: baremuxPath,
	prefix: "/baremux/",
	decorateReply: false,
});

fastify.setNotFoundHandler((req, reply) => reply.redirect("/"));

fastify.server.on("listening", () => {
	const address = fastify.server.address();

	// by default we are listening on 0.0.0.0 (every interface)
	// we just need to list a few
	console.log("Listening on:");
	console.log(`\thttp://localhost:${address.port}`);
	console.log(`\thttp://${hostname()}:${address.port}`);
	console.log(
		`\thttp://${
			address.family === "IPv6" ? `[${address.address}]` : address.address
		}:${address.port}`
	);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
	console.log("SIGTERM signal received: closing HTTP server");
	fastify.close();
	process.exit(0);
}

let port = parseInt(process.env.PORT || "");

if (isNaN(port)) port = 8080;

fastify.listen({
	port: port,
	host: "0.0.0.0",
});
