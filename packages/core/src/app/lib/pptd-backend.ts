import type { ActivityEvent, ActivitySnapshot } from '../../pptd/activity';
import type { AssetLibraryOptions, AssetLibraryResult } from '../../pptd/asset-library';
import type { DesignAuditOptions, DesignAuditReport } from '../../pptd/design-audit';
import type { LiveDrawing, LiveDrawingReceipt } from '../../pptd/live-drawing';
import type { ProjectFilePreview } from '../../pptd/project-file-preview';
import type { StoryBriefing, StoryBriefingOptions } from '../../pptd/project-insights';
import type { ProposalDecision, ProposalDetail, ProposalSummary } from '../../pptd/proposal-inbox';
import type { RenderScope } from '../../pptd/render-scope';
import { applySnapshotUpdate, type SnapshotUpdate } from '../../pptd/snapshot-delta';
import type {
  CreatePageCheckpointRequest,
  CreateProjectCheckpointsRequest,
  DeckSnapshot,
  DocumentEvent,
  HistorySummary,
  OperationReview,
  PageVersionSnapshot,
  PageVersionSummary,
  ProjectCheckpointsResult,
  TransactionRequest,
  TransactionResult,
} from '../../pptd/types';
import type { VideoCapabilities } from '../../pptd/video-encoder';
import type { importVideo } from '../../pptd/video-import';
import type { ExportJobStatus, ExportResult, VideoExportOptions } from '../../pptd/video-plan';
import {
  prepareResources,
  refreshProjectResources,
  resourceUrl,
  sessionHeaders,
  startProjectResources,
  stopProjectResources,
  subscribeAuthenticated,
} from './pptd-session';
import { prepareLocalVideo } from './pptd-video-import';

export type PptdSession = DeckSnapshot & { sessionToken: string };

export interface ProjectTreeNode {
  path: string;
  name: string;
  kind: 'file' | 'directory';
  role?: 'manifest' | 'page' | 'media' | 'metadata' | 'export' | 'other';
  pageId?: string;
  children?: ProjectTreeNode[];
}

export interface ProjectTree {
  entry: string;
  root: string;
  nodes: ProjectTreeNode[];
  truncated?: boolean;
}

export class PptdClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'PptdClientError';
  }
}

export interface PptdTransport {
  getSnapshot(): Promise<PptdSession>;
  getCommittedSnapshot?(base?: PptdSession): Promise<PptdSession>;
  recoverPending(): Promise<PptdSession>;
  commit(request: TransactionRequest): Promise<TransactionResult>;
  revert(
    kind: 'undo' | 'redo',
    operationId: string,
    requestId: string,
    clientId: string,
  ): Promise<TransactionResult>;
  subscribe(
    listener: (event: DocumentEvent) => void,
    onConnection: (connected: boolean) => void,
  ): () => void;
}

const API = `${(import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')}/__pptd`;

function queryPath(endpoint: string, options: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return `${endpoint}${params.size ? `?${params}` : ''}`;
}

export function pptdAssetUrl(path: string, exportId?: string): string {
  if (/^data:/i.test(path) || (!exportId && /^(?:https?:|blob:)/i.test(path))) return path;
  const prefix = exportId ? `${API}/exports/${encodeURIComponent(exportId)}` : API;
  return resourceUrl(`${prefix}/asset?path=${encodeURIComponent(path)}`);
}

export function pptdAssetPreviewUrl(path: string, size: 320 | 640 = 320): string {
  if (/^(?:https?:|data:|blob:)/i.test(path)) return path;
  return resourceUrl(`${API}/asset-preview?path=${encodeURIComponent(path)}&size=${size}`);
}

export function pptdProjectFileImageUrl(path: string, revision: string): string {
  return resourceUrl(
    `${API}${queryPath('/project-file-preview/image', { path, revision })}`,
    revision,
  );
}

export type TabletCompanionState = {
  running: boolean;
  mode?: 'local' | 'private';
  privateConfigured?: 'ready' | 'unconfigured' | 'invalid';
  paired: number;
  origin?: string;
  pageId?: string;
  pageLabel?: string;
  code?: string;
  expiresAt?: number;
};

export class PptdBackend implements PptdTransport {
  tabletCompanion(
    action: 'status' | 'start' | 'invite' | 'stop',
    scope?: RenderScope,
    mode?: 'local' | 'private',
  ) {
    return this.request<TabletCompanionState>(
      '/companion/' + action,
      action === 'status' ? undefined : { ...scope, ...(mode ? { mode } : {}) },
    );
  }
  rasterArt(pageId: string) {
    return this.request<{
      pageRevision: string;
      artwork: { elementId: string; psd: string } | null;
    }>(queryPath('/raster-art', { pageId }));
  }

  saveRasterArt(body: {
    pageId: string;
    pageRevision: string;
    elementId?: string;
    requestId: string;
    originClientId: string;
    png: string;
    psd: string;
  }): Promise<TransactionResult> {
    return this.request('/raster-art', body);
  }
  refreshResources(): Promise<void> {
    return refreshProjectResources(API);
  }

  subscribeProposals(listener: () => void): () => void {
    return subscribeAuthenticated(
      API,
      '/events',
      (event) => {
        if (event === 'proposals') listener();
      },
      (connected) => {
        if (connected) listener();
      },
    );
  }

  checkpointDiagnostics(pageId: string): Promise<{
    versions: PageVersionSummary[];
    failures: { versionId: string; message: string }[];
  }> {
    return this.request(
      queryPath('/pages/' + encodeURIComponent(pageId) + '/versions', { view: 'diagnostics' }),
    );
  }

  proposals(): Promise<ProposalSummary[]> {
    return this.request('/proposals');
  }

  proposal(id: string): Promise<ProposalDetail> {
    return this.request('/proposals/' + encodeURIComponent(id));
  }

  decideProposal(id: string, decision: ProposalDecision): Promise<ProposalDetail> {
    return this.request('/proposals/' + encodeURIComponent(id) + '/decision', decision);
  }

  selectProposalPages(
    id: string,
    body: { pageIds: string[]; previewHash: string },
  ): Promise<ProposalSummary> {
    return this.request('/proposals/' + encodeURIComponent(id) + '/subset', body);
  }

  operationReview(
    operationId: string,
    pageId?: string,
    signal?: AbortSignal,
  ): Promise<OperationReview> {
    return this.request(
      queryPath(`/reviews/${encodeURIComponent(operationId)}`, { pageId }),
      undefined,
      signal,
    );
  }

  activity(signal?: AbortSignal): Promise<ActivitySnapshot> {
    return this.request('/activity', undefined, signal);
  }

  designAudit(options: DesignAuditOptions = {}, signal?: AbortSignal): Promise<DesignAuditReport> {
    return this.request(queryPath('/design-audit', options), undefined, signal);
  }

  retryLiveDrawing(sessionId: string): Promise<TransactionResult> {
    return this.request('/live-drawing/retry', { action: 'finish', sessionId });
  }

  stopLiveDrawing(sessionId: string): Promise<{ cancelled: true }> {
    return this.request('/live-drawing/stop', { action: 'cancel', sessionId });
  }

  subscribeLiveDrawing(
    listener: (drawing: LiveDrawing | null) => void,
    complete: (receipt: LiveDrawingReceipt) => void,
  ): () => void {
    return subscribeAuthenticated(
      API,
      '/live-drawing/events',
      (event, data) => {
        if (event === 'drawing') listener(JSON.parse(data) as LiveDrawing | null);
        if (event === 'drawing-complete') complete(JSON.parse(data) as LiveDrawingReceipt);
      },
      (connected) => {
        if (!connected) listener(null);
      },
    );
  }

  subscribeActivity(
    listener: (event: ActivityEvent) => void,
    onConnection: (connected: boolean) => void,
  ): () => void {
    return subscribeAuthenticated(
      API,
      '/activity/events',
      (event, data) => {
        if (event === 'activity') listener(JSON.parse(data) as ActivityEvent);
      },
      onConnection,
    );
  }

  private async request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${API}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...(await sessionHeaders(API)) },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new PptdClientError(
        'NETWORK_ERROR',
        error instanceof Error ? error.message : '无法连接本地编辑服务',
      );
    }
    const payload = await response.json().catch(() => {
      throw new PptdClientError(
        'SERVICE_UNAVAILABLE',
        '尚未打开 PPTD 项目。请使用 huandeng open 启动本地项目。',
        response.status || 503,
      );
    });
    if (!response.ok || payload.ok === false) {
      const failure = payload.error ?? payload;
      throw new PptdClientError(
        failure.code ?? 'SERVICE_ERROR',
        failure.message ?? '本地编辑服务暂时不可用',
        response.status,
        failure.details ?? {},
      );
    }
    const exportId = /^\/exports\/([^/]+)\/snapshot$/.exec(path)?.[1];
    await prepareResources(API, payload, exportId);
    return payload as T;
  }

  async getSnapshot(): Promise<PptdSession> {
    return this.acceptSession(await this.request<PptdSession>('/session'));
  }

  async getCommittedSnapshot(base?: PptdSession): Promise<PptdSession> {
    if (base) {
      const update = await this.request<SnapshotUpdate & { sessionToken: string }>(
        queryPath('/changes', {
          epoch: base.epoch,
          sequence: base.sequence,
          manifestRevision: base.manifestRevision,
          metadataRevision: base.metadataRevision ?? 'null',
        }),
      );
      try {
        return this.acceptSession({
          ...applySnapshotUpdate(base, update),
          sessionToken: update.sessionToken,
        });
      } catch {}
    }
    return this.acceptSession(await this.request<PptdSession>('/current'));
  }

  async recoverPending(): Promise<PptdSession> {
    return this.acceptSession(await this.request<PptdSession>('/recover', {}));
  }

  private acceptSession(session: PptdSession): PptdSession {
    if (session.kind !== 'pptd' || !Array.isArray(session.pages) || !session.metadata) {
      throw new PptdClientError(
        'INVALID_SESSION',
        '本地服务没有返回有效的 PPTD 项目。请重新打开项目。',
        503,
      );
    }
    return session;
  }

  commit(request: TransactionRequest): Promise<TransactionResult> {
    return this.request('/transactions', request);
  }

  revert(
    kind: 'undo' | 'redo',
    operationId: string,
    requestId: string,
    clientId: string,
  ): Promise<TransactionResult> {
    return this.request(`/${kind}`, {
      operationId,
      requestId,
      actor: `huandeng-ui:${clientId}`,
      originClientId: clientId,
    });
  }

  history(): Promise<HistorySummary[]> {
    return this.request('/history');
  }

  project(): Promise<ProjectTree> {
    return this.request('/project');
  }

  filePreview(path: string, signal?: AbortSignal): Promise<ProjectFilePreview> {
    return this.request(queryPath('/project-file-preview', { path }), undefined, signal);
  }

  assets(options: AssetLibraryOptions = {}): Promise<AssetLibraryResult> {
    return this.request(queryPath('/assets', options));
  }

  briefing(options: StoryBriefingOptions = {}): Promise<StoryBriefing> {
    return this.request(queryPath('/story-briefing', options));
  }

  presentation(presentationId: string): Promise<DeckSnapshot> {
    return this.request(`/presentations/${encodeURIComponent(presentationId)}`);
  }

  pageHistory(
    pageId: string,
    view: 'checkpoints' | 'operations' = 'checkpoints',
  ): Promise<PageVersionSummary[]> {
    return this.request(`/pages/${encodeURIComponent(pageId)}/versions?view=${view}`);
  }

  recordPageVersion(request: CreatePageCheckpointRequest): Promise<PageVersionSummary> {
    return this.request(`/pages/${encodeURIComponent(request.pageId)}/checkpoints`, request);
  }

  recordProjectCheckpoints(
    request: CreateProjectCheckpointsRequest,
  ): Promise<ProjectCheckpointsResult> {
    return this.request('/checkpoints', request);
  }

  async importVideo(file: File): Promise<Awaited<ReturnType<typeof importVideo>>> {
    return this.request('/assets/import-video', await prepareLocalVideo(file));
  }

  async convertVideoToGif(
    file: File,
  ): Promise<{ path: string; name: string; width: number; height: number }> {
    if (file.size > 32 * 1024 * 1024) throw new Error('Select an MP4 no larger than 32 MiB.');
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read the selected MP4.'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(file);
    });
    return this.request('/assets/convert-gif', { name: file.name, base64: data });
  }
  async recognizeLocalFigure(file: File, signal?: AbortSignal): Promise<{ raw: string }> {
    if (file.size > 8 * 1024 * 1024) throw new Error('Select an image no larger than 8 MiB.');
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read the selected image.'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(file);
    });
    return this.request('/assets/recognize-local-figure', { name: file.name, base64 }, signal);
  }

  async importImage(
    file: File,
  ): Promise<{ path: string; name: string; width: number; height: number }> {
    if (file.size > 32 * 1024 * 1024) throw new Error('请选择小于 32 MiB 的图片。');
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('无法读取所选图片。'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(file);
    });
    return this.request('/assets/import', { name: file.name, base64 });
  }

  pageVersion(pageId: string, versionId: string): Promise<PageVersionSnapshot> {
    return this.request(
      `/pages/${encodeURIComponent(pageId)}/versions/${encodeURIComponent(versionId)}`,
    );
  }

  selection(
    pageId: string | null,
    elementIds: string[],
    clientId: string,
    context?: { presentationId: string; occurrenceId?: string; versionId?: string },
    lease?: { sequence: number; foreground: boolean },
  ): Promise<unknown> {
    return this.request('/selection', { pageId, elementIds, clientId, ...context, ...lease });
  }

  export(
    format: 'pptx' | 'pdf',
    presentationId: string | null = null,
    includeHidden = false,
    includeCut = false,
  ): Promise<{
    url: string;
    reportUrl: string;
    report: unknown;
    fileName: string;
  }> {
    return this.request('/export', {
      format,
      presentationId,
      includeHidden,
      ...(includeCut ? { includeCut } : {}),
    });
  }

  startProjectArchive(): Promise<ExportJobStatus> {
    return this.request('/export', { format: 'zip' });
  }

  exportSnapshot(exportId: string): Promise<DeckSnapshot> {
    return this.request(`/exports/${encodeURIComponent(exportId)}/snapshot`);
  }

  videoCapabilities(): Promise<VideoCapabilities> {
    return this.request('/video/capabilities');
  }

  startVideo(
    options: VideoExportOptions & {
      presentationId?: string | null;
      includeCut?: boolean;
      expectedVersionId?: string | null;
    },
  ): Promise<ExportJobStatus> {
    return this.request('/video', options);
  }

  exportStatus(id: string): Promise<ExportJobStatus> {
    return this.request(`/exports/${encodeURIComponent(id)}/status`);
  }

  cancelExport(jobId: string): Promise<ExportJobStatus> {
    return this.request('/exports/cancel', { jobId });
  }

  cancelVideo(jobId: string): Promise<ExportJobStatus> {
    return this.cancelExport(jobId);
  }

  render(
    pageId: string,
    occurrenceId?: string,
    presentationId?: string | null,
    options: {
      includeCut?: boolean;
      includeHidden?: boolean;
      expectedVersionId?: string | null;
    } = {},
  ): Promise<ExportResult> {
    return this.request('/render', { pageId, occurrenceId, presentationId, ...options });
  }

  subscribe(
    listener: (event: DocumentEvent) => void,
    onConnection: (connected: boolean) => void,
  ): () => void {
    startProjectResources(API);
    const unsubscribe = subscribeAuthenticated(
      API,
      '/events',
      (event, data) => {
        if (['message', 'document', 'change'].includes(event))
          listener(JSON.parse(data) as DocumentEvent);
      },
      onConnection,
    );
    return () => {
      unsubscribe();
      stopProjectResources();
    };
  }
}
