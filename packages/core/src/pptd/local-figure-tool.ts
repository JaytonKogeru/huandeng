import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PptdError } from './types';

const execute = promisify(execFile);
let running = false;

async function locate() {
  const override = process.env.HUANDENG_CELL_OFFLINE_ROOT;
  if (!override) {
    let bundled = import.meta.dirname;
    for (let i = 0; bundled && i < 3; i++) {
      const candidate = path.join(bundled, 'cell-offline');
      try {
        await fs.access(path.join(candidate, 'cell_offline', '__main__.py'));
        return candidate;
      } catch {}
      bundled = path.dirname(bundled);
    }
  }
  let root = path.resolve(override || process.cwd());
  for (let i = 0; i < 8; i++) {
    const candidate = override ? root : path.join(root, 'tools', 'cell-offline');
    try {
      await fs.access(path.join(candidate, 'cell_offline', '__main__.py'));
      return candidate;
    } catch {}
    const parent = path.dirname(root);
    if (override || parent === root) break;
    root = parent;
  }
  throw new PptdError(
    'INVALID_REQUEST',
    'Install the offline figure converter or import a .cell.json figure.',
  );
}

export async function recognizeLocalFigure(name: unknown, base64: unknown) {
  const ext = typeof name === 'string' ? path.extname(name).toLowerCase() : '';
  if (
    !['.png', '.jpg', '.jpeg', '.webp'].includes(ext) ||
    typeof base64 !== 'string' ||
    base64.length > 12 * 1024 * 1024 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  )
    throw new PptdError('INVALID_REQUEST', 'Choose a PNG, JPEG or WebP no larger than 8 MiB.');
  const data = Buffer.from(base64, 'base64');
  if (!data.length || data.length > 8 * 1024 * 1024)
    throw new PptdError('INVALID_REQUEST', 'Choose a PNG, JPEG or WebP no larger than 8 MiB.');
  if (running) throw new PptdError('INVALID_REQUEST', 'Offline recognition is already running.');
  running = true;
  let temp: string | undefined;
  try {
    const cwd = await locate();
    temp = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-local-figure-'));
    const source = path.join(temp, 'source' + ext);
    const scene = path.join(temp, 'figure.cell.json');
    await fs.writeFile(source, data);
    const python =
      process.env.HUANDENG_CELL_OFFLINE_PYTHON ||
      (process.platform === 'win32' ? 'python.exe' : 'python3');
    const tess = process.env.HUANDENG_CELL_OFFLINE_TESSERACT || 'tesseract';
    const lang = process.env.HUANDENG_CELL_OFFLINE_LANG || 'eng';
    try {
      await execute(
        python,
        [
          '-B',
          '-m',
          'cell_offline',
          source,
          '--output',
          path.join(temp, 'preview.pptx'),
          '--scene',
          scene,
          '--tesseract',
          tess,
          '--lang',
          lang,
        ],
        { cwd, timeout: 90000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      );
    } catch (error) {
      // Exit 2 intentionally emits a candidate requiring human review.
      if ((error as { code?: unknown }).code !== 2) {
        throw new PptdError(
          'INVALID_REQUEST',
          'Offline recognition failed. Check Python and the local OCR setup (Tesseract or RapidOCR).',
        );
      }
    }
    const sceneInfo = await fs.stat(scene).catch(() => null);
    if (!sceneInfo?.isFile())
      throw new PptdError(
        'INVALID_REQUEST',
        'Offline recognition did not produce an editable figure. Check the local OCR setup or insert the original image.',
      );
    if (sceneInfo.size > 8 * 1024 * 1024)
      throw new PptdError(
        'INVALID_REQUEST',
        'This figure has too much detail to insert as editable objects.',
      );
    return { raw: await fs.readFile(scene, 'utf8') };
  } finally {
    try {
      if (temp) await fs.rm(temp, { recursive: true, force: true });
    } finally {
      running = false;
    }
  }
}
