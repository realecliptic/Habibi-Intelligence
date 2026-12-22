# Chat error codes

When a reply fails, the chat shows a card that explains what happened and what to do, in the person's language, with a reference. Other chat problems show the same text and reference in a short notice. The texts are in `src/chat-errors.ts`. Image errors use `IMG` references and are listed in [FLUX setup](FLUX_SETUP.md).

| Reference | Code | Meaning |
| --- | --- | --- |
| CHAT-101 | `invalid_text` | The message is empty or too long |
| CHAT-102 | `invalid_attachment` | An attachment has an unsupported type or size |
| CHAT-103 | `file_prompt_invalid` | A file was asked for without a description |
| CHAT-104 | `provider_invalid_request` | The AI service rejected the request |
| CHAT-105 | `provider_safety_blocked` | The AI service's own safety filter stopped the reply |
| CHAT-201 | `provider_quota_reached` | The person's daily or monthly AI limit is used |
| CHAT-202 | `provider_daily_allowance`, `workers_ai_allowance` | The free daily Workers AI allowance is used |
| CHAT-203 | `provider_rate_limited` | The AI service is limiting requests, or the owner's key has a billing limit |
| CHAT-204 | `rate_limited` | Too many requests to our own service |
| CHAT-205, CHAT-206 | `message_limit`, `conversation_limit` | The chat, or the list of chats, is full |
| CHAT-207 | `collaborator_limit` | An editor used the owner's allowance for them |
| CHAT-208 | `attachment_capacity`, `file_storage_limit` | No room for more files |
| CHAT-300 | anything else | Look for the code in the Pi's logs |
| CHAT-301 | `provider_unavailable` | The AI service failed or did not answer |
| CHAT-302 | `generation_timed_out` | The reply took too long |
| CHAT-303 | `provider_paused` | An administrator paused the model |
| CHAT-304 | `provider_key_rejected` | The AI service refused the API key |
| CHAT-305 | `provider_output_limit` | The reply reached the model's length limit |
| CHAT-306, CHAT-307 | `file_invalid`, `file_too_large` | The file is incomplete, or too large for one reply |
| CHAT-401 | `generation_connection_lost` | The connection dropped during the reply |
| CHAT-402 | `storage_unavailable` | The Pi can't be reached |
| CHAT-403 | `generation_in_progress` | The chat already has a reply on its way |
| CHAT-404 | `conversation_changed`, `prompt_not_current`, `conversation_conflict`, `message_conflict`, `message_not_found` | The chat changed elsewhere |
| CHAT-405 | `conversation_not_found` | The chat was deleted or access was removed |
| CHAT-406 | `sign_in_required` | The session ended |
| CHAT-407, CHAT-408 | `share_view_only`, `share_key_consent` | What an editor or viewer of a shared chat may do |

A number is never reused for something else. The retry button is left out where trying again can't help. Nothing is sent again until the person asks.
