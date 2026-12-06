# HUANDENG Desktop Interaction Standard

This is the product UI contract, not the slide Editorial Standard. Prefer native Electron/OS behavior, the existing Base UI components, and shared CSS. Do not add a dependency or abstraction for a local interaction that already has a suitable primitive.

| Area | Default and acceptance |
|---|---|
| Selection and cursors | UI chrome is not selectable. Text inputs, inline document editing, diagnostic output, code, and explicitly copyable content remain selectable. Use a cursor appropriate to the operation; avoid browser-style accidental selection. |
| Windows | Use system close, resize, maximize, snap, and fullscreen. Keep drag regions separate from interactive controls. Preserve the existing trusted local navigation and shutdown/save contracts. |
| Commands | Reuse the command definitions and platform accelerators. Do not intercept text-editing keys or IME composition. Menus and tooltips must agree with actual command behavior. |
| Focus | A toolbar is one Tab stop with arrow navigation. Skip disabled controls. Canvas object Tab traversal must exit at either end without requiring a special escape sequence. Keep visible focus; restore it after closing a menu or dialog. F6 switches workspace regions. |
| Menus | Context menus act on the intended object and expose unavailable commands and shortcuts. Use existing Base UI menus, not a custom global menu manager. |
| Scrolling and zoom | Ordinary wheel gestures scroll rather than change focused numeric properties. Canvas modifier-wheel zoom remains distinct from interface zoom and anchored to the pointer. Preserve scroll/focus during editing. |
| Drag and resize | Provide a practical hit region without visual bulk. Pointer capture, pointer cancellation, lost capture, focus loss, and Escape must not leave a stale gesture. Cancellation restores the starting value. |
| Property editing | Keep native input behavior, deliberate keyboard stepping, units and bounds, Enter/blur commit and Escape cancel. Do not silently change values on mere focus or navigation. |
| Undo and redo | One user gesture is one logical operation. Preserve the shared writer, save/undo/history and conflict semantics; expose the affected change when the existing history supports it. |
| Feedback | Distinguish hover, pressed, selected, focus, disabled, busy and failure. Use existing tooltip and status components where needed; do not replace every harmless native title or add ornamental notifications. |
| Workspace | Preserve project, page, panel and zoom state across switching/restart using existing persistence. Never move or overwrite user projects to make a test pass. |
| Accessibility and system | Keep accessible names, keyboard operation, focus visibility, OS themes and reduced-motion support. Verify DPI, monitor, touchpad, screen reader and IME behavior on appropriate real systems before claiming those passes. |

## Capsule optical alignment

Use the shared `hd-capsule` / `hd-capsule-shell` CSS for actual pill buttons, labels, status islands and concentric control groups. Existing Badge and rounded-full Button variants use the same spacing; the Glass selection track consumes these tokens. Keep a stable line box, a non-shrinking symbol slot, symmetric text-only insets, and a smaller inset at an icon edge when its size permits. The spacing derives from capsule height and symbol em size; it is not a hard-coded per-label offset. For anonymous text plus a symbol, mark the symbol `data-icon="inline-start"` or `data-icon="inline-end"`. Use an explicit label span with `data-hd-capsule-label` for truncation. Pure icon buttons remain square and centered. Logical padding mirrors under RTL. A rare symbol-specific optical shift may use `--hd-capsule-symbol-x/y` after visual evidence; do not add runtime measurement or per-label hacks. Keep touch/desktop hit targets and focus behavior separate from the visual inset. Do not apply these rules to status dots, resize handles, canvas objects, or slide content.

Reference: [Apple Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities), [SF Symbols](https://developer.apple.com/design/human-interface-guidelines/sf-symbols), [custom symbol guides](https://developer.apple.com/documentation/technologyoverviews/creating-custom-sf-symbols). These support concentric margins and symbol/text alignment, not a published Dynamic Island pixel algorithm. HUANDENG uses its own scale-based optical default.

## Verification

Use the existing isolated Electron acceptance in scripts/verify-windows-release.mjs for actual selection, keyboard, wheel and resize behavior; keep existing native workspaces and writer tests. Test actual events and resulting state, not just CSS strings. Report the source/package identity, failed attempts, and untested platform cases. Preserve the original working project and installed app. A functional test is not a usability study.

Changes should remain local to the affected primitive. Only create a shared primitive when multiple real callers need it; no speculative state store, event bus, framework, duplicated design registry, or broad rewrite.
