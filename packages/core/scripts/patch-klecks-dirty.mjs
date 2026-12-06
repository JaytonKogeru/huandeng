import fs from 'node:fs/promises';
import path from 'node:path';

// A token belongs to the actual history entry, not a reused numerical undo index.
const patches = {
  'src/app/script/klecks/history/kl-history.ts': [
    [
      '    private index: number = 0;',
      '    private readonly paintHistoryTokens = new WeakMap<THistoryEntry, object>();\n    private index: number = 0;',
    ],
    [
      '    getTotalIndex(): number {',
      `    getCurrentPaintStateToken(): object {
        const entry = this.entries[this.index];
        let token = this.paintHistoryTokens.get(entry);
        if (!token) {
            token = {};
            this.paintHistoryTokens.set(entry, token);
        }
        return token;
    }

    getTotalIndex(): number {`,
    ],
  ],
  'src/app/script/main-embed.ts': [
    [
      '    slideReference?: CanvasImageSource;',
      '    slideReference?: CanvasImageSource;\n    onPaintDirtyChange?: (dirty: boolean) => void;',
    ],
    [
      '                    slideReference: this.p.slideReference,',
      '                    slideReference: this.p.slideReference,\n                    onPaintDirtyChange: this.p.onPaintDirtyChange,',
    ],
    [
      '            document.body.append(this.klApp.getElement());',
      '            document.body.append(this.klApp.getElement());\n            this.p.onPaintDirtyChange?.(false);',
    ],
  ],
  'src/app/script/app/kl-app.ts': [
    [
      '    slideReference?: CanvasImageSource;',
      '    slideReference?: CanvasImageSource;\n    onPaintDirtyChange?: (dirty: boolean) => void;',
    ],
    [
      '    private lastSavedHistoryIndex: number = 0;',
      `    private lastSavedHistoryIndex: number = 0;
    private lastSavedPaintState?: object;

    private emitPaintDirty(): void {
        this.embed?.onPaintDirtyChange?.(
            this.klHistory.getCurrentPaintStateToken() !== this.lastSavedPaintState,
        );
    }`,
    ],
    [
      `        this.klHistory.addListener(() => {
            this.easelProjectUpdater.update();
        });`,
      `        if (this.embed) this.lastSavedPaintState = this.klHistory.getCurrentPaintStateToken();
        this.klHistory.addListener(() => {
            this.easelProjectUpdater.update();
            this.emitPaintDirty();
        });`,
    ],
    [
      `                            this.embed!.onSubmit(
                                () => {
                                    this.updateLastSaved();`,
      `                            const submittedPaintState = this.klHistory.getCurrentPaintStateToken();
                            this.embed!.onSubmit(
                                () => {
                                    this.lastSavedPaintState = submittedPaintState;
                                    this.emitPaintDirty();
                                    this.updateLastSaved();`,
    ],
  ],
};

export async function patchKlecksDirty(source) {
  for (const [file, replacements] of Object.entries(patches)) {
    const filename = path.join(source, file);
    let content = (await fs.readFile(filename, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of replacements) {
      if (content.split(before).length !== 2)
        throw new Error(
          'The pinned Klecks source changed at the dirty-state patch anchor: ' + file,
        );
      content = content.replace(before, after);
    }
    await fs.writeFile(filename, content);
  }
}
