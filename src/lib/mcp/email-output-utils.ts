import type { EmailToolName } from "@/lib/agent/types";

/** Fields an MCP client never needs on a list row: it passed mailboxId itself, and url is an in-app path. */
const OMITTED_ROW_FIELDS = new Set(["mailboxId", "url"]);

const LIST_TOOLS = new Set<EmailToolName>([
	"get_thread",
	"list_emails",
	"search_emails",
]);

function compactEmailRow(row: unknown): unknown {
	if (!row || typeof row !== "object") {
		return row;
	}
	return Object.fromEntries(
		Object.entries(row).filter(
			([key, value]) =>
				value !== null && value !== undefined && !OMITTED_ROW_FIELDS.has(key)
		)
	);
}

/**
 * Trim list-style email tool results for MCP clients, where every byte is
 * model context. The in-app assistant keeps the full rows it renders.
 */
export function compactEmailToolResult(
	name: EmailToolName,
	result: unknown
): unknown {
	if (
		!LIST_TOOLS.has(name) ||
		!result ||
		typeof result !== "object" ||
		!("emails" in result) ||
		!Array.isArray(result.emails)
	) {
		return result;
	}
	return { ...result, emails: result.emails.map(compactEmailRow) };
}
