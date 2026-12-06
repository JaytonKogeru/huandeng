import fs from 'node:fs/promises';
import path from 'node:path';

const assets = ['atelier-editor.css', 'atelier-editor.js'];

export async function stageEditorAppearance(output) {
  const assetDirectory = path.join(output, 'assets');
  await fs.mkdir(assetDirectory, { recursive: true });
  for (const asset of assets)
    await fs.copyFile(
      new URL('../appearance/' + asset, import.meta.url),
      path.join(assetDirectory, asset),
    );
  const entry = path.join(output, 'huandeng.html');
  const tag =
    '    <link id="hd-atelier-editor-style" rel="stylesheet" href="/assets/atelier-editor.css">\n' +
    '    <script type="module" src="/assets/atelier-editor.js"></script>\n';
  const html = await fs.readFile(entry, 'utf8');
  if (!html.includes('</head>') || html.includes('hd-atelier-editor-style'))
    throw new Error('Unexpected Editor entry when staging appearance.');
  await fs.writeFile(entry, html.replace('</head>', tag + '</head>'));
}
