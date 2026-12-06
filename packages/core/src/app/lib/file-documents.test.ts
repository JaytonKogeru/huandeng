import { expect, it } from 'vitest';
import {
  closeFileDocument,
  emptyFileDocuments,
  fileDocumentPaths,
  openFileDocument,
} from './file-documents';

it('replaces only the preview, pins in place, normalizes paths and falls back to Slides', () => {
  let state = emptyFileDocuments;
  state = openFileDocument(state, 'notes/a.json', false);
  state = openFileDocument(state, 'media\\sample.svg', false);
  expect(fileDocumentPaths(state)).toEqual(['media/sample.svg']);
  expect(state.active).toBe('media/sample.svg');
  expect(state.temporary).toBe('media/sample.svg');
  state = openFileDocument(state, 'media/sample.svg', true);
  expect(state.temporary).toBeNull();
  expect(state.pinned).toEqual(['media/sample.svg']);
  state = openFileDocument(state, 'notes/a.json', false);
  state = openFileDocument(state, 'media/sample.svg', false);
  expect(state.active).toBe('media/sample.svg');
  expect(fileDocumentPaths(state)).toEqual(['media/sample.svg', 'notes/a.json']);
  state = openFileDocument(state, 'notes/a.json', true);
  state = openFileDocument(state, 'notes/a.json', true);
  expect(fileDocumentPaths(state)).toEqual(['media/sample.svg', 'notes/a.json']);
  expect(closeFileDocument(state, 'notes/a.json')).toEqual({
    active: null,
    pinned: ['media/sample.svg'],
    temporary: null,
  });
});
