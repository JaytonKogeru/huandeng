# HUANDENG 0.26.0 - Desktop Interaction

This milestone fixes reproduced desktop UX defects using the existing Electron, Base UI and writer architecture. No new runtime dependency, separate focus manager, design registry or testing framework.

- Native selection defaults across Editor chrome, welcome, new-project and workspace shell. Explicit copyable output, inputs and inline rich text remain selectable.
- Existing Base UI toolbar supplies roving focus, arrow navigation and a single Tab stop; menu triggers remain usable.
- Canvas object traversal exits at its boundary rather than cycling forever.
- Focused numeric fields keep the edit and keyboard stepping; ordinary wheel gestures scroll instead of changing their value.
- Wider panel-resize hit targets retain a thin visible divider; Escape, focus loss and pointer-capture loss cancel the gesture.
- Canonical product UI guidance: docs/DESKTOP-INTERACTION.md, linked from AGENTS.md. Slide editorial rules and document format are unchanged.

Local verification: 147 unit files, 1,550 passed, one existing skip; 26 native contracts; typecheck, Biome and build passed. Packaged Windows acceptance 13/13, including actual mouse drag, keyboard navigation, menu focus restoration, numeric wheel/arrow contrast and separator drag cancellation. Initial smoke failed on a test locator for an input with implicit text type; fixed the locator and reran without changing assertions or product code. The test package is built from clean 2e4f592; subsequent changes are test locator and release notes only.

Retain existing native menus, shortcuts, zoom, persistence, history and conflict controls. Do not churn harmless title attributes or redesign undo IPC without a demonstrated defect. Multi-monitor, high DPI, physical IME, touchpad and screen-reader validation are still outstanding. Existing user projects and running installations were not modified.
