# Reduce sensitive content

An account setting under Settings → Sensitive content, on by default. It is a personal preference on top of the safety rules that always apply. Turning it off removes only the extra steps below. It does not relax our own checks, a provider's policies or an administrator's settings, and there is no unrestricted mode.

The value is `reduceSensitive` in the account's existing preferences. A missing value means on, so no database change was needed. Nothing else is recorded: no topics, no matches and no history. The Pi reads the setting for each request, so a change applies from the next one on every device.

It cannot be turned off for guests or in shared chats, because other people read the result there. `reducesSensitive()` in `backend/sensitive-content.mjs` is the only place that decides.

## What it does

| Where | How |
| --- | --- |
| Replies, temporary chats, summaries and files | An instruction in the trusted system prompt, after custom instructions, for Gemma, ChatGPT, Claude and Gemini |
| Gemini | Also sends `BLOCK_ONLY_HIGH` for its four adjustable filters, which are off by default. The other providers have no setting for this |
| Strong language | A short list of English and Polish words is masked on the Pi |
| Disturbing but relevant passages | The model marks them, and the reader sees a warning with Show content |
| Images | The description check and the finished-image check get one more possible answer, `SENSITIVE`, which ends in IMG-106 |
| Web search | Exa's `moderation` option. Search returns text only, so there are no thumbnails to hide |

There are no extra AI requests and no new services. The instruction adds about 200 tokens to a reply. Exa documents `moderation` as part of the normal search request and lists no charge for it.

## Streaming

`sensitiveStream()` holds back the end of each chunk while it could still become a marker or a longer word. A marked passage is not streamed at all. It arrives with the finished reply and stays under its warning until the reader opens it. The final text goes through the same rules.

Saved replies hold the passage between `<!--sensitive-->` and `<!--/sensitive-->`, which Markdown leaves out. Shared links, offline copies, read aloud and search in chats respect the markers. Copy includes the passage.

The warning only covers content that every rule already allows. Refused text and images never reach the browser, so Show content has nothing to bypass.

## Limits

- Whether a reply is neutral, or a passage gets marked, is up to the AI model. No second model checks the text, because that would add requests and delay.
- The word list covers English and Polish. In other languages, strong language depends on the instruction.
- Image checks use Gemma on Workers AI. They can miss something or refuse something harmless.
- Replies and images made before the setting existed, or while it was off, are not checked again.
- People's own messages and uploads are not changed.

## Release and rollback

Release the Worker first, then the Pi. The new Worker accepts requests from the old Pi, but the old Worker rejects the new fields. To go back, do it in the opposite order: the Pi first, then the Worker.
