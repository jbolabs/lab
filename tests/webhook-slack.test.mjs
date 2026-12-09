import assert from "node:assert/strict";
import fs from "node:fs";
import nodePath from "node:path";
import test, { after } from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const { mkdtempSync, rmSync } = fs;
const { join } = nodePath;

const root = join(import.meta.dirname, "..");
const bundleDirectory = mkdtempSync(
	join(root, "node_modules", "webhook-slack-bundle-")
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
			export {
				formatSlackMailText,
				isSlackWebhookUrl,
				shortenName,
			} from "./src/lib/email/slack-webhook-utils.ts";
		`,
		resolveDir: root,
		sourcefile: "webhook-slack-entry.ts",
	},
	target: "node24",
	tsconfig: join(root, "tsconfig.json"),
});
const {
	SqliteDatabase,
	applyMigrations,
	dispatchWebhooks,
	formatSlackMailText,
	isSlackWebhookUrl,
	shortenName,
} = await import(pathToFileURL(join(bundleDirectory, "entry.mjs")).href);

const leadBody = `New HELOC application: Pat Q Sample ($40,000)

Contact
Name: Pat Q Sample
Phone: (555) 010-0199
Email: pat.sample@example.org
Date of birth: 01/02/1980

Property for this line of credit
Amount seeking: $40,000
Address: 1 Example Way, Springfield, ST 00000

Consent and source
Ad campaign: facebook / paid_social / <!channel> test
Lead ID: EF-TEST1234
Submitted from: https://equityfast.example/lp/digital-heloc?utm_source=facebook
`;

test("only https hooks.slack.com URLs get the Slack format", () => {
	assert.equal(
		isSlackWebhookUrl("https://hooks.slack.com/services/T0/B0/abc"),
		true
	);
	assert.equal(isSlackWebhookUrl("http://hooks.slack.com/services/x"), false);
	assert.equal(
		isSlackWebhookUrl("https://hooks.slack.com.example.net/services/x"),
		false
	);
	assert.equal(isSlackWebhookUrl("not a url"), false);
	assert.equal(shortenName("Kristin L Heath"), "Kristin H.");
	assert.equal(shortenName("Cher"), "Cher");
});

test("a lead email posts only name, amount, page, campaign and lead ID", () => {
	const text = formatSlackMailText({
		eventType: "message.inbound",
		from: "applications@equityfast.example",
		subject: "New EquityFast application: Pat Q Sample ($40,000)",
		text: leadBody,
	});
	assert.equal(
		text,
		"*New lead:* Pat S. · $40,000\nPage: /lp/digital-heloc · Campaign: facebook / paid_social / &lt;!channel&gt; test · Lead ID: EF-TEST1234"
	);
	for (const secret of [
		"555",
		"example.org",
		"1980",
		"Example Way",
		"Sample",
	]) {
		assert.equal(text.includes(secret), false, `leaked ${secret}`);
	}
});

test("other mail and untagged leads fall back to safe defaults", () => {
	assert.equal(
		formatSlackMailText({
			eventType: "message.inbound",
			from: "news@example.net",
			subject: "Weekly <digest>",
			text: "Hello",
		}),
		"*New mail from news@example.net:* Weekly &lt;digest&gt;"
	);
	assert.equal(
		formatSlackMailText({
			eventType: "message.inbound",
			from: null,
			subject: null,
			text: "Name: Lee Park\nAmount seeking: $5,000\nSubmitted from: https://equityfast.example/",
		}),
		"*New lead:* Lee P. · $5,000\nPage: home page · Campaign: none · Lead ID: none"
	);
	assert.equal(
		formatSlackMailText({
			eventType: "message.failed",
			from: "owner@example.com",
			subject: "Quote",
			text: leadBody,
		}),
		"*Mail failed to send:* Quote"
	);
});

test("a Slack webhook gets the lead summary instead of the JSON event", async (t) => {
	const database = new SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await applyMigrations(database, join(root, "drizzle", "migrations"));

	const sent = [];
	const realFetch = globalThis.fetch;
	globalThis.fetch = (url, init) => {
		sent.push({ body: JSON.parse(init.body), url: String(url) });
		return Promise.resolve(new Response("ok", { status: 200 }));
	};
	t.after(() => {
		globalThis.fetch = realFetch;
	});

	database.db
		.prepare(
			"INSERT INTO users (id, email, password_hash, name, created_at) VALUES ('user-1', 'owner@example.com', 'hash', 'Owner', 1)"
		)
		.run();
	database.db
		.prepare(
			"INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at) VALUES ('domain-1', 'user-1', 'example.com', 'zone-1', 'active', 1)"
		)
		.run();
	database.db
		.prepare(
			"INSERT INTO mailboxes (id, user_id, domain_id, local_part, created_at) VALUES ('mailbox-1', 'user-1', 'domain-1', 'owner', 1)"
		)
		.run();
	database.db
		.prepare(
			"INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, subject, text_body, status, created_at) VALUES ('lead', 'user-1', 'mailbox-1', 'inbound', 'applications@equityfast.example', 'owner@example.com', 'New EquityFast application: Pat Q Sample ($40,000)', ?, 'received', 2)"
		)
		.run(leadBody);
	database.db
		.prepare(
			`INSERT INTO webhooks (id, user_id, url, secret, events, enabled, max_attempts, query, created_at)
			VALUES ('slack', 'user-1', 'https://hooks.slack.com/services/T0/B0/abc', 'whsec_a', '["message.inbound"]', 1, 1, 'from:applications@equityfast.example', 1),
				('json', 'user-1', 'https://receiver.example/hook', 'whsec_b', '["message.inbound"]', 1, 1, NULL, 1)`
		)
		.run();

	await dispatchWebhooks({ DB: database }, "user-1", "message.inbound", {
		messageId: "lead",
		snippet: "Phone: (555) 010-0199",
	});

	assert.deepEqual(
		sent.map(({ url }) => url),
		[
			"https://hooks.slack.com/services/T0/B0/abc",
			"https://receiver.example/hook",
		]
	);
	assert.deepEqual(Object.keys(sent[0].body), ["text"]);
	assert.match(sent[0].body.text, /^\*New lead:\* Pat S\. · \$40,000/);
	assert.equal(sent[1].body.type, "message.inbound");
	const stored = database.db
		.prepare(
			"SELECT payload FROM webhook_deliveries WHERE webhook_id = 'slack'"
		)
		.get();
	assert.equal(stored.payload.includes("555"), false);
});
