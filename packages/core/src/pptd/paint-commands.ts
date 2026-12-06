import { validatePaintCommand as validate } from '../../paint/paint-command-contract.js';

export {
  paintBlendModes,
  paintBrushes,
  paintCommandSchema,
  paintCommandSchemas,
  paintFilterSchemas,
} from '../../paint/paint-command-contract.js';

export type PaintCommandOp =
  | 'state'
  | 'stroke'
  | 'brush.set'
  | 'layer.add'
  | 'layer.select'
  | 'layer.remove'
  | 'layer.duplicate'
  | 'layer.rename'
  | 'layer.move'
  | 'layer.opacity'
  | 'layer.visibility'
  | 'layer.clipping'
  | 'layer.blend'
  | 'layer.merge'
  | 'layer.merge-all'
  | 'layer.clear'
  | 'fill'
  | 'flood'
  | 'shape'
  | 'gradient'
  | 'text'
  | 'selection.set'
  | 'selection.clear'
  | 'selection.commit'
  | 'selection.discard'
  | 'tool.set'
  | 'color.read'
  | 'image.import'
  | 'import.psd'
  | 'filter'
  | 'undo'
  | 'redo'
  | 'save'
  | 'export'
  | 'close'
  | 'reference.set'
  | 'view.set';
/** JSON payload; validatePaintCommand narrows each op through its shared closed schema. */
export type PaintCommand = {
  [key: string]: unknown;
  op: PaintCommandOp;
  expectedPaintRevision?: string;
  discard?: boolean;
  format?: 'png' | 'psd';
};
export interface PaintCommandResult {
  [key: string]: unknown;
  paintRevision: string;
  dirty: boolean;
  busy: boolean;
  width: number;
  height: number;
  activeLayerId: string;
  layers: {
    id: string;
    index: number;
    name: string;
    opacity: number;
    visible: boolean;
    clipping: boolean;
    blend: string;
  }[];
  base64?: string;
  mimeType?: string;
  savedTarget?: { pageRevision: string; elementId?: string; operationId?: string };
  closed?: boolean;
}
export type PaintCommandHandler = (command: PaintCommand) => Promise<PaintCommandResult>;
export function validatePaintCommand(value: unknown): PaintCommand {
  return validate(value) as PaintCommand;
}
