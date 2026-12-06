export interface FileDocuments {
  active: string | null;
  pinned: string[];
  temporary: string | null;
}
export const emptyFileDocuments: FileDocuments = { active: null, pinned: [], temporary: null };

export function fileDocumentPaths(state: FileDocuments): string[] {
  return state.temporary ? [...state.pinned, state.temporary] : state.pinned;
}
export function openFileDocument(state: FileDocuments, path: string, pin: boolean): FileDocuments {
  const normalized = path.replaceAll('\\', '/');
  if (state.pinned.includes(normalized)) return { ...state, active: normalized };
  if (!pin) return { ...state, active: normalized, temporary: normalized };
  return {
    active: normalized,
    pinned: [...state.pinned, normalized],
    temporary: state.temporary === normalized ? null : state.temporary,
  };
}
export function closeFileDocument(state: FileDocuments, path: string): FileDocuments {
  return {
    active: state.active === path ? null : state.active,
    pinned: state.pinned.filter((entry) => entry !== path),
    temporary: state.temporary === path ? null : state.temporary,
  };
}
