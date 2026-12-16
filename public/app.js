"use strict";
const $ = (id) => document.getElementById(id);
const { ScramjetController } = $scramjetLoadController();
const scramjet = new ScramjetController({ files: { wasm: "/scram/scramjet.wasm.wasm", all: "/scram/scramjet.all.js", sync: "/scram/scramjet.sync.js" } });
const connection = new BareMux.BareMuxConnection("/baremux/worker.js");
let frame, ready;

function normalize(input) {
	let s = input.trim();
	if (!/^https?:\/\//i.test(s)) {
		if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) throw new Error("Поддерживаются только http и https");
		s = "https://" + s;
	}
	let u;
	try { u = new URL(s); } catch { throw new Error("Проверьте адрес сайта"); }
	if (!u.hostname.includes(".") || u.username) throw new Error("Проверьте адрес сайта");
	return u.href;
}
async function init() {
	await scramjet.init();
	await navigator.serviceWorker.register("/sw.js");
	await navigator.serviceWorker.ready;
	const websocket = location.origin.replace(/^http/, "ws") + "/wisp/";
	await connection.setTransport("/libcurl/index.mjs", [{ websocket }]);
}
async function go(input) {
	try {
		const url = normalize(input);
		$("status").textContent = "Открываю…";
		ready ||= init().catch((e) => { ready = null; throw e; });
		await ready;
		if (!frame) {
			frame = scramjet.createFrame();
			frame.frame.allow = "fullscreen";
			frame.addEventListener("urlchange", (e) => { $("current").value = e.url; save("history", e.url); });
			$("view").append(frame.frame);
		}
		$("home").hidden = true;
		$("view").hidden = false;
		$("current").value = url;
		frame.go(url);
		save("history", url);
		$("status").textContent = "Готов";
	} catch (e) {
		$("status").textContent = e.message;
		if (!$("view").hidden) alert(e.message);
	}
}
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
function write(k, list) {
	try { localStorage.setItem(k, JSON.stringify(list)); } catch { /* storage unavailable */ }
	render();
}
function save(k, url) {
	const list = read(k);
	const old = list.find((x) => x.url === url);
	write(k, [old || { url, title: url }, ...list.filter((x) => x !== old)].slice(0, 50));
}
function button(text, label, fn) {
	const b = document.createElement("button");
	b.textContent = text; b.title = label; b.onclick = fn;
	return b;
}
function render() {
	for (const k of ["marks", "history"]) {
		$(k).replaceChildren(...read(k).map((item, i) => {
			const li = document.createElement("li");
			const edit = (change) => { const l = read(k); change(l); write(k, l); };
			li.append(button(item.title, item.url, () => go(item.url)));
			if (k === "marks") li.append(button("✎", "Переименовать", () => { const t = prompt("Название", item.title); if (t) edit((l) => (l[i].title = t)); }));
			li.append(button("✕", "Удалить", () => edit((l) => l.splice(i, 1))));
			return li;
		}));
	}
}
const actions = {
	home: () => { $("view").hidden = true; $("home").hidden = false; frame.frame.src = "about:blank"; },
	back: () => frame.back(),
	forward: () => frame.forward(),
	reload: () => frame.reload(),
	stop: () => frame.frame.contentWindow.stop(),
	mark: () => save("marks", $("current").value),
	full: () => (document.fullscreenElement ? document.exitFullscreen() : $("view").requestFullscreen?.()),
};
$("bar").onclick = (e) => actions[e.target.dataset.a]?.();
$("handle").onclick = () => ($("bar").hidden = !$("bar").hidden);
$("go").onsubmit = (e) => { e.preventDefault(); go($("url").value); };
$("nav").onsubmit = (e) => { e.preventDefault(); go($("current").value); };
$("clear").onclick = () => write("history", []);
fetch("/config.json").then((r) => r.json()).then((c) => { document.title = c.name; document.querySelector(".name").textContent = c.name; });
render();
