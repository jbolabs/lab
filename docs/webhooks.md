# Webhooks

**Admin → Webhooks** posts message events to your own HTTPS endpoints. Each delivery is a JSON body `{ "type": "<event>", "data": { … } }` with these headers:

- `X-Email-Platform-Event`: `message.inbound`, `message.outbound` or `message.failed`
- `X-Email-Platform-Signature`: hex HMAC-SHA256 of the raw body, keyed with the endpoint's signing secret (shown once, at creation or rotation)
- `X-Email-Platform-Delivery` and `X-Email-Platform-Attempt`: the delivery id and attempt number

Failed deliveries retry with exponential backoff up to the endpoint's max attempts.

`message.inbound` data: `messageId`, `mailboxId`, `threadId`, `from`, `to`, `cc`, `subject`, `snippet`, `status` (`received`, `spam`, …), `spamVerdict`, `spamScore`. Read the full message with the API or the MCP `get_email` tool.

An endpoint can set a filter in the search box's grammar, for example `subject:"New application"` or `from:billing@example.com has:attachment`. Only messages that match it produce deliveries; an empty filter delivers every message. A filter that can't be evaluated delivers anyway.
