export const paintBrushes: readonly string[];
export const paintBlendModes: readonly string[];
export const paintFilterSchemas: Record<string, Record<string, unknown>>;
export const paintCommandSchemas: Record<string, Record<string, unknown>>;
export const paintCommandSchema: Record<string, unknown>;
export function validatePaintCommand(
  value: unknown,
): Record<string, unknown> & { op: string; expectedPaintRevision?: string };
