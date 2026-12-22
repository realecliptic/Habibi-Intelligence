# Habibi Intelligence for iOS and Android, version 3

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
| `src/mobile-ui-v3/useSwipeBack.ts` | Swipe right to go up one level |
| `src/mobile-ui-v3/useBackButton.ts` | Android's Back button and gesture |
| `src/mobile-ui-v3/motion.css`, `motion.ts` | Motion tokens, menu and sheet transitions, press light, reduced motion |
| `src/mobile-ui-v3/GlanceCards.tsx`, `glance.css` | Class and weather sheet |
| `src/icons.tsx`, `src/mobile-ui-v3/Glyph.tsx`, `phosphor.ts` | Icon names used by the app, and the installed app's icon set |
| `src/components/Avatar.tsx` | Google picture, then initials, then a silhouette for guests |
| `src/mobile-ui-v3/suggestions.ts` | Picks a suggestion from the device clock. No request is made |
| `public/pwa/mobile-ui-v2.css` | Sign-in, access, help and offline pages |

## Android

The installed Android app uses the same layout, colours, icons and motion. Letters are drawn in Android's own font, because Apple's licence does not allow San Francisco outside its devices. What differs is how it meets the system:

- **Back** goes up one level, like the swipe: menu or dialog, archived chats or folder, sidebar, settings page, settings list. In a chat or on the welcome screen it leaves the app. It uses `CloseWatcher`, so nothing is added to the page history. In a browser without it, Back leaves the app.
- **Keyboard:** `navigator.virtualKeyboard.overlaysContent` stops Chrome resizing or moving the page, and the composer rises by the reported height. Without that API, the iPhone code runs.
- **Bars:** `theme-color` colours the status bar. `register.js` sets it before the first paint and the workspace follows the theme. The manifest colours are for the launch screen, which cannot follow the light theme.
- **Icons:** `maskable-512.png` fills the whole square, because Android cuts its own shape. `badge-96.png` is the white symbol for notifications in the status bar.
- `.main-panel` uses `overflow: clip`. With `hidden`, Chrome scrolls it to show a focused field and pushes the header off the screen.

Simulated in Chromium at 360 × 740, 412 × 892, 800 × 1280 and landscape. The Back button is tested with the same close request that Escape sends. Still needs a physical Android phone: the real keyboard, Back gesture, status and navigation bars, installing, launch screen, notifications, TalkBack and scrolling smoothness.

## Version 3.1

A refinement of version 3 with the same layout and direction.

Problems the audit found and 3.1 fixed:

- Provider logos sat on white squares in the dark theme. The model menu repeated "Available", wrapped its descriptions and coloured the same status two ways.
- Page text showed through menus, sheets and the header.
- The class and weather sheet was dense, had no current lesson and cut the forecast off.
- Multi-line text was squeezed between the composer's buttons. The jump button covered readable text. Notices looked like reply content.
- Menus closed without an exit, the reply jumped or blinked on completion, and the page could stop following a reply while the keyboard closed.
- Missing pictures fell back to a generic person or a broken image. The sidebar ignored the chosen accent.
- Many near-identical text sizes, some American spellings and settings pages with leftover desktop controls.

### Icons

Components import icons from `src/icons.tsx`, never from `lucide-react`. Desktop and browser tabs draw Lucide as before. The installed app draws Phosphor (MIT), and only the weights it uses are bundled, in the mobile chunk. To add one: add it to `scripts/phosphor-icons.mjs`, then run `node scripts/phosphor-icons.mjs <path to @phosphor-icons/core assets>`. `phosphor.ts` is generated. Provider logos and Habibi branding are not part of the set. Do not embed SF Symbols: their licence does not cover web apps.

### Type and motion

- Use the `--type-*` tokens instead of new font sizes.
- Use `--press`, `--quick`, `--menu-in`, `--menu-out`, `--sheet` and `--spring`. Menus stay mounted through `usePresence` until their exit ends, and reversing one midway is safe.
- Swiping right goes up one level in the app's structure, never back through the pages visited: settings page, settings list, chat, sidebar. Keep the header's back button and the swipe on the same handler.
- Nothing renders continuously except the streaming indicators. Reduced motion removes all of it.

### Profile picture

The API returns the picture URL from the verified Google token, refreshed at each sign-in. Initials wait 1.2 seconds while a picture loads, so they do not flash.

### Updates

Hashed assets are not cached by the service worker, and the page itself always comes from the network. A new release appears the next time the app is opened. Bump the cache name only when `service-worker.js` or its shell list changes. Checked by installing version 3, swapping in 3.1 and reopening: the new build loaded and local data stayed.

### Size

Compressed, against version 3: main script +2.8 KB, mobile script +19.2 KB (mostly the icons), mobile styles +4.2 KB. The desktop stylesheet is unchanged.

## Rules for changing it

- Glass is for controls and menus. Messages and settings groups use plain fills.
- `.glass` paints on pseudo-elements, so a menu inside a control can still blur the page. `.glass-surface` paints on the element. Do not nest them.
- `light-dark()` accepts colours only. Use a `[data-theme]` rule for opacity or sizes.
- Safari does not apply SVG displacement in `backdrop-filter`, so the lit edge is drawn rather than refracted.
- The shell is `100vh`, not `100dvh`: an installed app can launch one status bar short, and only a full-height page corrects it.
- Move the composer dock with `bottom`, never `transform`. A transform would trap the fixed tap-to-close layer inside it.
- While the keyboard is open, a Home Screen app can lose one status bar of layout height, and iOS then scrolls the page by that much. `useViewport` moves the shell to match, using `visualViewport.pageTop`. WebKit's `scrollY` already includes `offsetTop`, so never add them. Do not call `scrollTo` while the keyboard is open: iOS reports the result late and the shell jumps. Fixed layers use the `-fixed` properties, everything inside the shell uses `--keyboard`.
- iOS reports the final page position before it slides there, so following it makes the shell bounce. The composer therefore takes focus with `preventScroll`, for taps too, and the page stays still while the composer rises. Fields that still make iOS slide the page, such as those in settings, rely on the short `top` transition on the shell.
- `register.js` loads before the first paint in `index.html`. If it is deferred, the browser theme's purple background flashes at launch.
- Text fields stay at 16px or larger so iOS does not zoom.

## Checked by simulation

- 375 × 812, 390 × 844, 393 × 852, 402 × 874, 430 × 932 and 440 × 956 in light and dark, plus landscape and iPad, in Chromium with simulated safe areas.
- Simulated keyboard, multi-line text, attachments, image creation, streaming and stop, editing, message and chat menus, search, sharing, folders, temporary chat, all 16 settings pages, guest workspace, all five accents, larger text, high contrast and reduced motion.
- WebKitGTK 2.52 rendered the welcome screen, menus, class and weather sheet, composer, streamed chat, sidebar and settings.
- Desktop and ordinary mobile-browser screenshots matched the previous build, apart from a few pixels of anti-aliasing noise that vary between runs.

## Needs a physical iPhone

Real keyboard timing, the home indicator strip, the status bar area, launch height, scrolling smoothness, dictation, camera, rotation, VoiceOver and Dynamic Type.

## Known limits

- Weather text is English only, as before.
- Centred dialogs close without an exit animation.
- Menus appear without the growth effect where `@starting-style` is missing (iOS before 17.5).

## Going back

The previous interface is commit `c3de6d5`. Reverting the version 3 pull request restores it. Only the Worker needs deploying.
