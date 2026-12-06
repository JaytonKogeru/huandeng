import { groupChildren } from '../../../pptd/grouping';
import type { PptdElement } from '../../../pptd/types';

export interface LayerRow {
  element: PptdElement;
  depth: number;
  parentId?: string;
  expandable: boolean;
}

// Group wrappers are structural; use the occupied positions of their members.
export function visibleLayerRows(
  elements: PptdElement[],
  expanded: ReadonlySet<string>,
): LayerRow[] {
  const children = new Map(elements.map((element) => [element.elementId, groupChildren(element)]));
  const index = new Map(elements.map((element, position) => [element.elementId, position]));
  const owner = new Map<string, string>();
  for (const [id, members] of children) for (const child of members) owner.set(child, id);
  const scopes = new Map<string | undefined, PptdElement[]>();
  const order = new Map<string, number>();
  const occupiedIndex = (id: string): number => {
    const memo = order.get(id);
    if (memo !== undefined) return memo;
    const members = children.get(id) ?? [];
    const result = members.length ? Math.min(...members.map(occupiedIndex)) : (index.get(id) ?? 0);
    order.set(id, result);
    return result;
  };

  for (const element of elements) {
    const parentId = owner.get(element.elementId);
    const siblings = scopes.get(parentId);
    if (siblings) siblings.push(element);
    else scopes.set(parentId, [element]);
  }
  const rows: LayerRow[] = [];
  const visit = (parentId: string | undefined, depth: number) => {
    const siblings = scopes.get(parentId) ?? [];
    siblings.sort((a, b) => occupiedIndex(b.elementId) - occupiedIndex(a.elementId));
    for (const element of siblings) {
      const expandable = Boolean(scopes.get(element.elementId)?.length);
      rows.push({ element, depth, parentId, expandable });
      if (expandable && expanded.has(element.elementId)) visit(element.elementId, depth + 1);
    }
  };
  visit(undefined, 0);
  return rows;
}
