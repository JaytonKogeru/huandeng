import fs from 'node:fs/promises';
import path from 'node:path';

const appImport = `import { createPaintEngine } from './huandeng-paint/paint-engine.js';
import { loadAgPsd } from '../klecks/storage/load-ag-psd';
import { klPsdToKlProject, psdToKlPsd } from '../klecks/storage/psd';
`;
const appSetup = `        this.paintCommands = createPaintEngine({
            canvas: this.klCanvas,
            history: this.klHistory,
            tempHistory,
            brushes: brushUiMap,
            filters: KL.FILTER_LIB,
            activeLayer: () => currentLayerIndex,
            selectLayer: setCurrentLayer,
            selectBrush: (brushId: TBrushId) => brushTabRow.open(brushId),
            isDirty: () => this.klHistory.getCurrentPaintStateToken() !== this.lastSavedPaintState,
            isBusy: () => this.isDrawing() || tempHistory.getIsActive(),
            isDrawing: () => this.isDrawing(),
            commitTransform: () => applyUncommitted(),
            discardTransform: () => discardUncommitted(),
            tool: () => this.easel.getTool(),
            setTool: (tool: TKlAppToolId) => this.easel.setTool(tool),
            undo: () => undo(),
            redo: () => redo(),
            view: () => this.easel.getTransform(),
            setReference: (visible: boolean) => {
                window.dispatchEvent(new CustomEvent('huandeng-paint:reference-visibility', { detail: visible }));
                const checkbox = document.getElementById('paint-reference-visible') as HTMLInputElement | null;
                if (checkbox) checkbox.checked = visible;
            },
            setView: (command: any) => {
                const current = this.easel.getTransform();
                const { scale = current.scale, angleDeg = current.angleDeg, x = current.x, y = current.y } = command;
                if (scale < EASEL_MIN_SCALE || scale > EASEL_MAX_SCALE) throw new Error('Paint scale is outside the engine range.');
                this.easel.setTransform({ scale, angleDeg, x, y, isMirrored: command.mirrored ?? current.isMirrored });
            },
            refresh: () => {
                this.layersUi.update(currentLayerIndex);
                this.easelProjectUpdater.update();
                this.easel.requestRender();
            },
            getPNG: () => this.getPNG(),
            getPSD: () => this.getPSD(),
            layerImage: (index: number, selectionOnly: boolean) => {
                const original = this.klCanvas.getLayer(index).canvas;
                if (!selectionOnly || !this.klCanvas.getSelection()) return original;
                const result = BB.canvas(original.width, original.height);
                const context = BB.ctx(result);
                context.clip(getSelectionPath2d(this.klCanvas.getSelection()!));
                context.drawImage(original, 0, 0);
                return result;
            },
            readPSD: async (buffer: ArrayBuffer) => {
                const parser = await loadAgPsd();
                return klPsdToKlProject(psdToKlPsd(parser.readPsd(buffer)));
            },
            save: () => new Promise<void>((resolve, reject) => {
                if (!this.embed) { reject(new Error('Painting is not embedded.')); return; }
                const submitted = this.klHistory.getCurrentPaintStateToken();
                this.embed.onSubmit(() => {
                    this.lastSavedPaintState = submitted;
                    this.emitPaintDirty();
                    this.updateLastSaved();
                    resolve();
                }, () => reject(new Error('Paint save was not acknowledged. Read the host error and retry the retained save.')));
            }),
        });
`;
const patches = {
  'src/app/script/app/kl-app.ts': [
    [
      "import { getIconUrl } from '../icon/icon';",
      appImport + "import { getIconUrl } from '../icon/icon';",
    ],
    [
      '    private readonly rootEl: HTMLElement;',
      '    private paintCommands?: ReturnType<typeof createPaintEngine>;\n    private readonly rootEl: HTMLElement;',
    ],
    ['        this.saveReminder?.init();', appSetup + '        this.saveReminder?.init();'],
    [
      '    async getPNG(): Promise<Blob> {',
      `    async executePaintCommand(command: unknown): Promise<unknown> {
        if (!this.paintCommands) throw new Error('Painting tools are not initialized.');
        return await this.paintCommands.execute(command);
    }

    async getPNG(): Promise<Blob> {`,
    ],
  ],
  'src/app/script/main-embed.ts': [
    [
      '    async getPNG(): Promise<Blob> {',
      `    async executePaintCommand(command: unknown): Promise<unknown> {
        if (!this.klApp) throw new Error('App not initialized');
        return await this.klApp.executePaintCommand(command);
    }

    async getPNG(): Promise<Blob> {`,
    ],
  ],
  'src/app/script/embed/bootstrap/embed-wrapper.ts': [
    [
      '    getPNG = async (): Promise<Blob> => {',
      `    executePaintCommand = async (command: unknown): Promise<unknown> => {
        if (!this.embed) throw new Error('Embed not initialized');
        return await this.embed.executePaintCommand(command);
    };

    getPNG = async (): Promise<Blob> => {`,
    ],
  ],
};

export async function patchKlecksCommands(source) {
  for (const [file, replacements] of Object.entries(patches)) {
    const filename = path.join(source, file);
    let content = (await fs.readFile(filename, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of replacements) {
      if (content.split(before).length !== 2)
        throw new Error('Pinned Klecks command patch anchor changed: ' + file);
      content = content.replace(before, after);
    }
    await fs.writeFile(filename, content);
  }
  const target = path.join(source, 'src/app/script/app/huandeng-paint');
  await fs.mkdir(target, { recursive: true });
  for (const file of ['paint-command-contract.js', 'paint-engine.js']) {
    await fs.copyFile(path.resolve(import.meta.dirname, '../paint', file), path.join(target, file));
  }
}
