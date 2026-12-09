/**
 * Slack incoming webhooks take `{ text }` and reject any other body, so a
 * webhook pointed at one gets a short Slack message instead of the JSON event.
 * Lead emails are boiled down to a few allowlisted fields so phone numbers,
 * emails, addresses and dates of birth never reach a channel.
 */

export function isSlackWebhookUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (
			parsed.protocol === "https:" && parsed.hostname === "hooks.slack.com"
		);
	} catch {
		return false;
	}
}

/** Slack treats &, < and > as control characters (links, mentions, @channel). */
export function escapeSlackText(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

/** Labels are fixed words with no regex characters, so they go in as written. */
function readLabel(text: string, label: string): string | null {
	const match = new RegExp(String.raw`^[ \t]*${label}:[ \t]*(.+)$`, "imu").exec(
		text
	);
	const value = match?.[1]?.trim();
	return value || null;
}

/** "Kristin L Heath" becomes "Kristin H."; a single word stays as it is. */
export function shortenName(name: string): string {
	const parts = name.trim().split(/\s+/u).filter(Boolean);
	if (parts.length < 2) {
		return parts[0] ?? "";
	}
	const last = parts.at(-1) ?? "";
	return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}

function pageFromUrl(value: string): string {
	try {
		const { pathname } = new URL(value);
		return pathname === "/" ? "home page" : pathname;
	} catch {
		return value;
	}
}

export interface LeadSummary {
	name: string | null;
	amount: string | null;
	page: string | null;
	campaign: string | null;
	leadId: string | null;
}

/** Reads a lead email's labelled lines, or returns null when it isn't one. */
export function summarizeLead(text: string): LeadSummary | null {
	const leadId = readLabel(text, "Lead ID");
	const amount = readLabel(text, "Amount seeking");
	if (!leadId && !amount) {
		return null;
	}
	const name = readLabel(text, "Name");
	const submittedFrom = readLabel(text, "Submitted from");
	return {
		amount,
		campaign: readLabel(text, "Ad campaign"),
		leadId,
		name: name ? shortenName(name) : null,
		page: submittedFrom ? pageFromUrl(submittedFrom) : null,
	};
}

export function formatLeadText(lead: LeadSummary): string {
	const headline = [lead.name ?? "Unnamed", lead.amount].filter(Boolean);
	const details = [
		`Page: ${lead.page ?? "unknown"}`,
		`Campaign: ${lead.campaign ?? "none"}`,
		`Lead ID: ${lead.leadId ?? "none"}`,
	];
	return [
		`*New lead:* ${escapeSlackText(headline.join(" · "))}`,
		escapeSlackText(details.join(" · ")),
	].join("\n");
}

export interface SlackMailInput {
	eventType: string;
	from: string | null;
	subject: string | null;
	text: string | null;
}

export function formatSlackMailText(input: SlackMailInput): string {
	const subject = escapeSlackText(input.subject?.trim() || "(no subject)");
	if (input.eventType === "message.outbound") {
		return `*Mail sent:* ${subject}`;
	}
	if (input.eventType === "message.failed") {
		return `*Mail failed to send:* ${subject}`;
	}
	const lead = input.text ? summarizeLead(input.text) : null;
	if (lead) {
		return formatLeadText(lead);
	}
	const from = escapeSlackText(input.from ?? "unknown sender");
	return `*New mail from ${from}:* ${subject}`;
}
