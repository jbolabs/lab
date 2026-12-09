import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import nodePath from "node:path";
import test, { after } from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

import { deferredPromise } from "./helpers/deferred.mjs";

const { mkdtempSync, rmSync } = fs;
const { join } = nodePath;

const root = join(import.meta.dirname, "..");
const bundleDirectory = mkdtempSync(
	join(root, "node_modules", "webhook-filter-bundle-")
);
after(() => rmSync(bundleDirectory, { force: true, recursive: true }));
await build({
	alias: {
		"cloudflare:workers": "./server/runtime/cloudflare-workers.ts",
	},
	bundle: true,
	format: "esm",
	logLevel: "silent",
	outfile: join(bundleDirectory, "entry.mjs"),
	packages: "external",
	platform: "node",
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { dispatchWebhooks } from "./src/lib/email/webhooks.ts";
		`,
		resolveDir: root,
		sourcefile: "webhook-filter-entry.ts",
	},
	target: "node24",
	tsconfig: join(root, "tsconfig.json"),
});
const { SqliteDatabase, applyMigrations, dispatchWebhooks } = await import(
	pathToFileURL(join(bundleDirectory, "entry.mjs")).href
);

test("a webhook query delivers only matching messages", async (t) => {
	const database = new SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await applyMigrations(database, join(root, "drizzle", "migrations"));

	const received = [];
	const server = createServer(async (request, response) => {
		let raw = "";
		for await (const chunk of request) {
			raw += chunk;
		}
		received.push({ body: JSON.parse(raw), path: request.url });
		response.writeHead(200).end("ok");
	});
	await deferredPromise((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});
	t.after(() => server.close());
	const base = `http://127.0.0.1:${server.address().port}`;

	database.db.exec(`
		INSERT INTO users (id, email, password_hash, name, created_at) VALUES ('user-1', 'owner@example.com', 'hash', 'Owner', 1);
		INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at) VALUES ('domain-1', 'user-1', 'example.com', 'zone-1', 'active', 1);
		INSERT INTO mailboxes (id, user_id, domain_id, local_part, created_at) VALUES ('mailbox-1', 'user-1', 'domain-1', 'owner', 1);
		INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, subject, text_body, status, created_at)
		VALUES ('lead', 'user-1', 'mailbox-1', 'inbound', 'applications@example.net', 'owner@example.com', 'New EquityFast application', 'Loan amount', 'received', 2),
			('other', 'user-1', 'mailbox-1', 'inbound', 'news@example.net', 'owner@example.com', 'Weekly digest', 'Hello', 'received', 3);
		INSERT INTO webhooks (id, user_id, url, secret, events, enabled, max_attempts, query, created_at)
		VALUES ('all', 'user-1', '${base}/all', 'whsec_a', '["message.inbound"]', 1, 1, NULL, 1),
			('leads', 'user-1', '${base}/leads', 'whsec_b', '["message.inbound"]', 1, 1, 'subject:"EquityFast application"', 1);
	`);
	const env = { DB: database };

	await dispatchWebhooks(env, "user-1", "message.inbound", {
		messageId: "lead",
	});
	await dispatchWebhooks(env, "user-1", "message.inbound", {
		messageId: "other",
	});

	assert.deepEqual(
		received.map(({ path, body }) => `${path} ${body.data.messageId}`),
		["/all lead", "/leads lead", "/all other"]
	);
	assert.equal(
		database.db
			.prepare(
				"SELECT count(*) AS count FROM webhook_deliveries WHERE webhook_id = 'leads'"
			)
			.get().count,
		1
	);
});
