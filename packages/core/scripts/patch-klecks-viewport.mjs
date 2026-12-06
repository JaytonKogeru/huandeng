import fs from 'node:fs/promises';
import path from 'node:path';

// Viewport only: not a project layer, not in edits, history, PSD or PNG.
const patches = {
  'src/languages/_base-en.json5': [
    ['"submit": "Submit"', '"submit": "Save to slide"'],
    ['"value": "Submit Drawing"', '"value": "Save painting to the current slide"'],
    ['"value": "Submit drawing?"', '"value": "Save painting to the current slide?"'],
    ['"value": "Submitting"', '"value": "Saving to slide"'],
  ],
  'src/languages/zh-CN.json5': [
    [
      "original: 'Submit',\n    value: '提交'",
      "original: 'Save to slide',\n    value: '保存到本页'",
    ],
    [
      "original: 'Submit Drawing',\n    value: '提交作品'",
      "original: 'Save painting to the current slide',\n    value: '保存画作到当前幻灯片'",
    ],
    [
      "original: 'Submit drawing?',\n    value: '确认提交？'",
      "original: 'Save painting to the current slide?',\n    value: '保存画作到当前幻灯片？'",
    ],
    [
      "original: 'Submitting',\n    value: '提交中'",
      "original: 'Saving to slide',\n    value: '正在保存到幻灯片'",
    ],
  ],
  'src/app/script/main-embed.ts': [
    [
      '    project?: TKlEmbedProject;',
      '    project?: TKlEmbedProject;\n    slideReference?: CanvasImageSource;',
    ],
    [
      '                    onSubmit: this.p.onSubmit,',
      '                    onSubmit: this.p.onSubmit,\n                    slideReference: this.p.slideReference,',
    ],
  ],
  'src/app/script/app/kl-app.ts': [
    [
      "this.embed\n                ? 'left'",
      "this.embed\n                ? this.embed.slideReference ? 'right' : 'left'",
    ],
    [
      'type TKlAppOptionsEmbed = {',
      'type TKlAppOptionsEmbed = {\n    slideReference?: CanvasImageSource;',
    ],
    [
      '        this.easel = new Easel({',
      '        this.easel = new Easel({\n            slideReference: this.embed?.slideReference,',
    ],
  ],
  'src/app/script/klecks/ui/easel/easel.ts': [
    [
      '    private getFitTransform()',
      '    private readonly fitSlideReference: boolean;\n\n    private getFitTransform()',
    ],
    [
      '            { width: this.width, height: this.height },\n            true,\n',
      '            { width: this.width, height: this.height },\n            true,\n            this.fitSlideReference ? Math.min(32, this.width / 8, this.height / 8) : 0,\n',
    ],
    [
      '    resetOrFitTransform(isImmediate?: boolean): void {',
      '    resetOrFitTransform(isImmediate?: boolean): void {\n        if (this.fitSlideReference) { this.fitTransform(isImmediate); return; }',
    ],
    [
      'export type TEaselParams<GToolId extends string> = {',
      'export type TEaselParams<GToolId extends string> = {\n    slideReference?: CanvasImageSource;',
    ],
    [
      '        this.viewport = new ProjectViewport({',
      '        this.fitSlideReference = p.slideReference !== undefined;\n        this.viewport = new ProjectViewport({\n            slideReference: p.slideReference,',
    ],
  ],
  'src/app/script/klecks/ui/project-viewport/project-viewport.ts': [
    [
      '        this.ctx = BB.ctx(this.canvas);',
      "        this.ctx = BB.ctx(this.canvas);\n        if (this.slideReference) this.canvas.classList.add('hd-paint-slide-surface');",
    ],
    [
      "        if (this.background === 'checker') {",
      "        if (this.background === 'checker' || (this.slideReference && this.background === undefined)) {",
    ],
    [
      '    destroy(): void {',
      "    destroy(): void {\n        window.removeEventListener('huandeng-paint:reference-visibility', this.onSlideReferenceVisibility);",
    ],
    [
      'export type TProjectViewportParams = {',
      'export type TProjectViewportParams = {\n    slideReference?: CanvasImageSource;',
    ],
    [
      '    constructor(p: TProjectViewportParams) {',
      "    private readonly slideReference?: CanvasImageSource;\n    private showSlideReference = true;\n    private onSlideReferenceVisibility = (event: Event) => {\n        this.showSlideReference = (event as CustomEvent<boolean>).detail === true;\n        this.render();\n    };\n\n    constructor(p: TProjectViewportParams) {\n        this.slideReference = p.slideReference;\n        if (this.slideReference) window.addEventListener('huandeng-paint:reference-visibility', this.onSlideReferenceVisibility);",
    ],
    [
      '        this.renderAfter?.(this.ctx, renderedTransform);',
      `        if (this.slideReference && this.showSlideReference) {
            // Same rendered transform as artwork; never passed to LayerCompositor.
            this.ctx.save();
            this.ctx.globalCompositeOperation = 'destination-over';
            this.ctx.drawImage(this.slideReference, 0, 0, this.project.width, this.project.height);
            this.ctx.restore();
        }

        this.renderAfter?.(this.ctx, renderedTransform);`,
    ],
  ],
};

export async function patchKlecksViewport(source) {
  for (const [file, replacements] of Object.entries(patches)) {
    const filename = path.join(source, file);
    let content = (await fs.readFile(filename, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of replacements) {
      if (content.split(before).length !== 2)
        throw new Error('The pinned Klecks source changed at the viewport patch anchor: ' + file);
      content = content.replace(before, after);
    }
    await fs.writeFile(filename, content);
  }
}
