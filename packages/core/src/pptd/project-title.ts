import { PptdError } from './types';

export function projectTitle(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > 240 ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029;
    })
  )
    throw new PptdError(
      'INVALID_REQUEST',
      'Project title must be a single line of 1–240 characters.',
    );
  return value.trim();
}
