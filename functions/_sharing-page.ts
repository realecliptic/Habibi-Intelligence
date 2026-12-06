export function sharedLinkPage() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Shared conversation · Habibi Intelligence</title>
<link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/shared-conversation.css">
<script src="/shared-conversation.js" defer></script></head>
<body><main><header><a href="/"><img src="/habibi-intelligence-logo.png" alt=""> Habibi Intelligence</a>
<a href="/workspace">Open workspace</a></header>
<h1 id="title">Shared conversation</h1><p id="status" role="status">Loading conversation…</p>
<a id="sign-in" href="/login" target="_blank" rel="noopener noreferrer" hidden>Sign in with Google</a>
<section id="messages" aria-label="Conversation messages"></section></main></body></html>`;
}
