// Names the herdr tab hosting this omp pane after the omp session name.
// Lives beside herdr's managed herdr-omp-agent-state.ts, which herdr overwrites on
// reinstall; this file is not managed by herdr.
//
// Ownership: herdr cannot tell an auto-numbered tab from one renamed by hand except by
// its label, so this extension only overwrites a tab label that is still herdr's
// automatic one (the tab's position, all digits) or the label it wrote itself
// (recorded as a pane metadata token, which
// survives omp restarts in the same pane). Hand-picked names and tabs already named by
// another pane's omp are left alone.
import net from "node:net";

const socketPath = process.env.HERDR_SOCKET_PATH;
const socketEndpoint =
	process.platform === "win32" && socketPath ? `\\\\.\\pipe\\${socketPath}` : socketPath;
const paneId = process.env.HERDR_PANE_ID;
// OMPCODE=1 marks an omp started from a parent omp's shell; the parent owns the tab.
const enabled = process.env.HERDR_ENV === "1" && !!socketPath && !!paneId && process.env.OMPCODE !== "1";

const SOURCE = "omp:tab-title";
const OWNER_TOKEN = "omp_tab_label";
const MAX_LABEL = 40;
const POLL_MS = 2000;
const TIMEOUT_MS = 1500;

interface HerdrPane {
	tabId: string;
	ownerLabel: string | undefined;
}

interface HerdrTab {
	tabId: string;
	label: string;
}

interface OmpExtensionApi {
	getSessionName(): string | undefined;
	on(event: string, handler: (event: unknown, ctx: { hasUI?: boolean }) => void): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** One request/response over herdr's newline-delimited JSON socket; the `result` field, or `undefined` on any failure. */
function call(method: string, params: Record<string, unknown>): Promise<unknown> {
	const { promise, resolve } = Promise.withResolvers<unknown>();
	let buf = "";
	const socket = net.createConnection(socketEndpoint!);
	const finish = (value: unknown) => {
		clearTimeout(timer);
		socket.destroy();
		resolve(value);
	};
	const timer = setTimeout(() => finish(undefined), TIMEOUT_MS);
	timer.unref?.();
	socket.setEncoding("utf8");
	socket.on("error", () => finish(undefined));
	socket.on("end", () => finish(undefined));
	socket.on("connect", () =>
		socket.write(`${JSON.stringify({ id: `${SOURCE}:${method}:${Date.now()}`, method, params })}\n`),
	);
	socket.on("data", chunk => {
		buf += chunk;
		const nl = buf.indexOf("\n");
		if (nl < 0) return;
		try {
			const msg: unknown = JSON.parse(buf.slice(0, nl));
			finish(isRecord(msg) ? msg.result : undefined);
		} catch {
			finish(undefined);
		}
	});
	return promise;
}

async function getPane(): Promise<HerdrPane | undefined> {
	const result = await call("pane.get", { pane_id: paneId });
	const pane = isRecord(result) ? result.pane : undefined;
	if (!isRecord(pane) || typeof pane.tab_id !== "string") return undefined;
	const owner = isRecord(pane.tokens) ? pane.tokens[OWNER_TOKEN] : undefined;
	return { tabId: pane.tab_id, ownerLabel: typeof owner === "string" ? owner : undefined };
}

async function getTab(tabId: string): Promise<HerdrTab | undefined> {
	const result = await call("tab.get", { tab_id: tabId });
	const tab = isRecord(result) ? result.tab : undefined;
	if (!isRecord(tab) || typeof tab.label !== "string") return undefined;
	return { tabId, label: tab.label };
}

// Title icons are nerd-font glyphs (private use, \p{Co}) or, with emoji icon settings,
// pictographs; both are dropped so the tab shows only the text.
function toLabel(name: string): string {
	const flat = name
		.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Extended_Pictographic}\u{FE0F}]+/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	const chars = [...flat];
	return chars.length <= MAX_LABEL ? flat : `${chars.slice(0, MAX_LABEL - 1).join("").trimEnd()}…`;
}

export default function (pi: OmpExtensionApi) {
	if (!enabled) return;

	let settled: string | undefined; // label already applied (or deliberately skipped) by this process
	let syncing = false;
	let timer: NodeJS.Timeout | undefined;

	async function sync() {
		if (syncing) return;
		const name = pi.getSessionName();
		if (!name) return;
		const label = toLabel(name);
		if (!label || label === settled) return;
		syncing = true;
		try {
			const pane = await getPane();
			if (!pane) return;
			const tab = await getTab(pane.tabId);
			if (!tab) return;
			if (tab.label !== label) {
				// Auto labels are the tab's position; the API's `number` is the tab ID's and can differ.
				const owned = /^\d+$/.test(tab.label) || tab.label === pane.ownerLabel;
				if (!owned) {
					settled = label;
					return;
				}
				if (!(await call("tab.rename", { tab_id: tab.tabId, label }))) return;
			}
			if (pane.ownerLabel !== label) {
				await call("pane.report_metadata", { pane_id: paneId, source: SOURCE, tokens: { [OWNER_TOKEN]: label } });
			}
			settled = label;
		} finally {
			syncing = false;
		}
	}

	// Only the interactive root session names the tab; subagent and print sessions have no UI.
	function start(ctx: { hasUI?: boolean }) {
		if (ctx.hasUI !== true) return;
		void sync();
		if (timer) return;
		timer = setInterval(() => void sync(), POLL_MS);
		timer.unref?.();
	}

	pi.on("session_start", (_event, ctx) => start(ctx));
	pi.on("session_switch", (_event, ctx) => start(ctx));
	pi.on("session_shutdown", () => {
		clearInterval(timer);
		timer = undefined;
	});
}
