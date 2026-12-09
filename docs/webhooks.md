# Webhooks

**Admin → Webhooks** posts message events to your own HTTPS endpoints. Each delivery is a JSON body `{ "type": "<event>", "data": { … } }` with these headers:

- `X-Email-Platform-Event`: `message.inbound`, `message.outbound` or `message.failed`
- `X-Email-Platform-Signature`: hex HMAC-SHA256 of the raw body, keyed with the endpoint's signing secret (shown once, at creation or rotation)
- `X-Email-Platform-Delivery` and `X-Email-Platform-Attempt`: the delivery id and attempt number

Failed deliveries retry with exponential backoff up to the endpoint's max attempts.

`message.inbound` data: `messageId`, `mailboxId`, `threadId`, `from`, `to`, `cc`, `subject`, `snippet`, `status` (`received`, `spam`, …), `spamVerdict`, `spamScore`. Read the full message with the API or the MCP `get_email` tool.

An endpoint can set a filter in the search box's grammar, for example `subject:"New application"` or `from:billing@example.com has:attachment`. Only messages that match it produce deliveries; an empty filter delivers every message. A filter that can't be evaluated delivers anyway.

## Slack

An endpoint whose URL is a Slack incoming webhook (`https://hooks.slack.com/…`) gets a Slack message `{ "text": … }` instead of the JSON event, since Slack rejects any other body. The Slack URL is itself the secret, so keep it out of chats and commits.

- **Lead emails** (any message with a `Lead ID:` or `Amount seeking:` line) post one short summary: first name and last initial, amount, page, ad campaign and lead ID. Phone, email, address, date of birth and income never leave the inbox.
- **Other inbound mail** posts the sender and subject.
- **`message.outbound` and `message.failed`** post the subject only.

Pair it with a filter such as `from:applications@equityfast.homes` so the channel only hears about the mail it's for.
