# Habibi Intelligence for iOS, version 3

The installed app's interface. It replaces Mobile UI V2 and changes presentation only: no API, schema, provider, dependency or running cost changed.

## Activation

`public/pwa/register.js` sets `data-mobile-ui-v2` on `<html>` in a secure, installed mobile context: standalone display mode or Apple's standalone flag, plus evidence of iOS, iPadOS or touch Android. Desktop, desktop installs and ordinary browser tabs keep the original interface.

The attribute and `/pwa/mobile-ui-v2.css` keep their old names on purpose. The service worker, the Worker's public file list, the signed-out pages and the tests all refer to them.

## Files

| File | Purpose |
| --- | --- |
| `src/mobile-ui-v3/glass.css` | Material tokens, `.glass` variants, `.glass-surface`, fallbacks, accent light and the ambient background |
| `src/mobile-ui-v3/shell.css` | Colour and size tokens, layout, header, welcome screen, composer |
| `src/mobile-ui-v3/conversation.css` | Messages, code, tables, message menus, scroll-to-latest |
| `src/mobile-ui-v3/surfaces.css` | Menus, sheets, sidebar, settings, dialogs, notices |
| `src/mobile-ui-v3/presentation.tsx` | Header, model and mode menu, profile menu, class and weather pill, welcome screen, notice sheet, settings index |
| `src/mobile-ui-v3/useViewport.ts` | Publishes the keyboard height as `--keyboard` |
| `src/mobile-ui-v3/useSwipeDismiss.ts` | Swipe to close the sidebar and sheets |
| `src/mobile-ui-v3/suggestions.ts` | Picks a suggestion from the device clock. No request is made |
| `public/pwa/mobile-ui-v2.css` | Sign-in, access, help and offline pages |

## Rules for changing it

- Glass is for controls and menus. Messages and settings groups use plain fills.
- `.glass` paints on pseudo-elements, so a menu inside a control can still blur the page. `.glass-surface` paints on the element. Do not nest them.
- `light-dark()` accepts colours only. Use a `[data-theme]` rule for opacity or sizes.
- Safari does not apply SVG displacement in `backdrop-filter`, so the lit edge is drawn rather than refracted.
- The shell is `100vh`, not `100dvh`: an installed app can launch one status bar short, and only a full-height page corrects it.
- Move the composer dock with `bottom`, never `transform`. A transform would trap the fixed tap-to-close layer inside it.
- Text fields stay at 16px or larger so iOS does not zoom.

## Checked by simulation

- 375 × 812, 390 × 844, 393 × 852, 402 × 874, 430 × 932 and 440 × 956 in light and dark, plus landscape and iPad, in Chromium with simulated safe areas.
- Simulated keyboard, multi-line text, attachments, image creation, streaming and stop, editing, message and chat menus, search, sharing, folders, temporary chat, all 16 settings pages, guest workspace, all five accents, larger text, high contrast and reduced motion.
- WebKitGTK 2.52 rendered the welcome screen, menus, composer, streamed chat and sidebar.
- Desktop and ordinary mobile-browser screenshots matched the previous build pixel for pixel, apart from the ticking clock.

## Needs a physical iPhone

Real keyboard timing, the home indicator strip, the status bar area, launch height, scrolling smoothness, dictation, camera, rotation, VoiceOver and Dynamic Type.

## Going back

The previous interface is commit `c3de6d5`. Reverting the version 3 commit restores it. Only the Worker needs deploying.
