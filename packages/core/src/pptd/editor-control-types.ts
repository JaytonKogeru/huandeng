export interface EditorControlCommand {
  type: string;
  [key: string]: unknown;
}

export type EditorControlState = Record<string, unknown>;

export interface EditorControlExpected {
  pageId?: string | null;
  pageRevision?: string;
}

export interface EditorControlRequest {
  requestId: string;
  deckId: string;
  epoch: string;
  clientId: string;
  command: EditorControlCommand;
  expected?: EditorControlExpected;
}

export interface EditorControlClient {
  clientId: string;
  deckId: string;
  epoch: string;
  commands: string[];
  state: EditorControlState;
  lastSeenAt: number;
  expiresAt: number;
}

export interface EditorControlDelivery extends EditorControlRequest {
  deliveryId: string;
}

export interface EditorControlReceipt {
  requestId: string;
  clientId: string;
  epoch: string;
  commandType: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'indeterminate';
  submittedAt: number;
  startedAt?: number;
  completedAt?: number;
  result?: unknown;
  state?: EditorControlState;
  error?: { code: string; message: string };
  resultDigest?: string;
  resultExpired?: boolean;
}

export interface EditorControlExecution {
  result: unknown;
  /** Terminal operations start only after their acceptance receipt has been saved. */
  afterAcknowledged?: () => void | Promise<void>;
}

export interface EditorCommandDefinition {
  type: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
