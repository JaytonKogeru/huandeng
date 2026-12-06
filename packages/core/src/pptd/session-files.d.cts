export function runtimeRoot(): string;
export function discoveryPath(entry: string, readerUrl?: string): string;
export function discoveryFiles(options: {
  entry?: string;
  url?: string;
  includeReaders?: boolean;
}): Promise<string[]>;
export function loopbackOrigin(value: string): string;
export function projectKey(entry: string): string;
export function readDiscoveryRecord(file: string): Promise<unknown>;
