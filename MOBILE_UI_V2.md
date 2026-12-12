# Mobile UI V2

## Activation

The shared PWA registration script sets `data-mobile-ui-v2` only in a secure, installed mobile context. It requires either standalone display mode or Apple's explicit standalone flag, plus device evidence for iOS, iPadOS with a desktop-style user agent, or touch-capable Android. Desktop installations, browser tabs, ordinary Home Screen shortcuts, and uncertain devices use the original interface.

The React workspace loads the mobile presentation and stylesheet only after activation. Auth, Help, and offline documents request the small standalone stylesheet from the same origin when activated. The service worker caches the public offline files and waits for open app windows to close before replacing the previous version. It does not cache authenticated views or API responses.

## What changed

- A compact toolbar puts conversation history, model and response mode, and New conversation within reach. Weather, lesson details, and the clock have a separate compact row.
- The new conversation screen uses the official mark, a time-aware greeting, and the existing prompt suggestions. The bottom composer reuses uploads, tools, dictation, and draft previews.
- The chat view reuses Markdown, syntax highlighting, streaming, scroll tracking, and reply actions. Message controls and horizontal scroll regions are sized for touch.
- The drawer keeps account switching, history, search, folders, shared chats, chat actions, and settings. It supports an optional swipe on its header, a close button, and tap outside. It avoids capturing the edge used by the OS gesture.
- Settings uses grouped navigation. Account, security, appearance, privacy, permissions, notifications, sharing, and administration retain their existing components and behaviour. Search, pickers, and confirmations use the standalone presentation. The installed Help page provides a direct link back to the workspace.
- Standalone sizing follows the visual viewport and CSS safe areas. The workspace uses its existing theme, accent, text size, and reduced-motion preferences. The New conversation button can pulse supported vibration hardware on a direct tap when reduced motion is off.

No new dependencies, backend routes, credentials, or migrations are required.

## Files

| Area | Created | Modified |
| --- | --- | --- |
| Installed workspace | `src/mobile-ui-v2/presentation.tsx`, `src/mobile-ui-v2/useMobileUIV2.ts`, `src/mobile-ui-v2/workspace.css` | `src/App.tsx`, `src/components/Attachments.tsx`, `src/components/SettingsView.tsx`, `src/components/Sidebar.tsx`, `src/workspace-language.ts` |
| Installed pages and offline support | `public/pwa/mobile-ui-v2.css` | `public/pwa/register.js`, `public/pwa/offline.html`, `public/service-worker.js`, `functions/_google-pages.ts`, `functions/_legal.ts`, `src/worker.ts` |
| Verification and status | `tests/mobile-ui-v2.test.mjs`, `MOBILE_UI_V2.md` | `PROJECT_STATUS.md` |

## Verification

- The production build and all 70 automated tests passed. The activation tests cover the requested mode and device combinations, including desktop installs and unsupported environments.
- Browser automation checked activation with simulated device and standalone signals. Desktop and mobile browser screenshots of the homepage, login, workspace, and Help matched the previous build pixel for pixel with live time, weather, and external Google login status masked.
- Chromium checked the installed layout at 320 × 640, 430 × 932, and 844 × 390. It exercised toolbar sheets, lesson and weather panels, file attachments, simulated keyboard resizing, guest-to-personal switching, offline launch, and reconnection.
- Mobile WebKit checked the installed login styling, streamed Markdown with a table and code block, search, themes and accent colours, account and notification settings, administration, and Help.
- Chromium checked notification onboarding, device registration, preference changes, the test-notification endpoint, device removal, and foreground refresh with simulated notification permissions and delivery.

## Release and device checks

Cloudflare is serving Mobile UI V2. Live before-and-after screenshots of the homepage, login, and Help matched for ordinary desktop and mobile sessions. Simulated installed iPhone and Android sessions passed the live login, Help, offline, and reconnect checks. The simulated desktop install kept the original layout. Close and reopen the installed app so the updated service worker can activate. Test the Home Screen app with **Open as Web App** enabled, an ordinary Home Screen shortcut, and an Android Chrome install. On physical devices, check portrait and landscape safe areas, the real keyboard, Google and authenticator sign-in, camera capture, voice dictation, notification delivery, and background return. Actual OS feedback, including vibration, depends on the platform and its settings.

[Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) · [Apple button guidance](https://developer.apple.com/design/human-interface-guidelines/buttons) · [Browser vibration support](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate)
