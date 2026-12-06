#!/usr/bin/env node

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import type { AuthoringGateInput } from './authoring-gate.ts';
import { connectClient, queryPath } from './client.ts';
import type { DesignAuditReport } from './design-audit.ts';
import { resolveProjectEntry } from './project-entry.cjs';
import { initializeProject } from './project-initialize.cjs';
import { projectTitle } from './project-title.ts';
import type { TransactionRequest } from './types.ts';

const program = new Command('huandeng')
  .description('HUANDENG Editor — one document for people and external agents')
  .option('--url <url>', 'connect to an active local editor')
  .option('--entry <path>', 'find the active editor for this PPTD file or project folder');
const print = (value: unknown): void => {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
};
const client = () => connectClient(program.opts());

async function readCommandFile(file: string, limitMiB = 40) {
  if ((await fs.stat(file)).size > limitMiB * 1024 * 1024)
    throw new Error(`Command JSON exceeds ${limitMiB} MiB.`);
  return JSON.parse(await fs.readFile(file, 'utf8'));
}
const expectedVersion = (value: string | undefined) => (value === 'live' ? null : value);

program
  .command('capabilities')
  .description('Discover live clients and typed operation schemas on demand')
  .option(
    '--domain <domain>',
    'summary, document, authoring, editor, paint, project, coverage or all',
    'summary',
  )
  .action(async (options) =>
    print(await (await client()).request(queryPath('/capabilities', { domain: options.domain }))),
  );
program
  .command('authoring-plan <requestFile>')
  .description(
    'Plan a typed authoring action and return its exact transaction, selection and writer preview',
  )
  .action(async (file) =>
    print(await (await client()).request('/authoring/plan', await readCommandFile(file))),
  );
program
  .command('project-action <requestFile>')
  .description(
    'Execute a typed project action from capabilities: redo, checkpoints, diagnostics, files, recovery or assets',
  )
  .action(async (file) => {
    const { performProjectAction } = await import('./project-actions');
    print(await performProjectAction(await client(), await readCommandFile(file, 48)));
  });
const editor = program
  .command('editor')
  .description('Control an explicitly identified live Editor through typed commands');
editor
  .command('clients')
  .action(async () => print(await (await client()).request('/editor/clients')));
editor
  .command('execute <requestFile>')
  .description(
    'Submit an explicit requestId/deckId/epoch/clientId/command envelope; preserve identical bytes on retry',
  )
  .action(async (file) =>
    print(await (await client()).request('/editor/execute', await readCommandFile(file))),
  );
editor
  .command('receipt <requestId>')
  .description('Read status without executing again; indeterminate means reconcile actual state')
  .action(async (requestId) =>
    print(await (await client()).request(`/editor/receipts/${encodeURIComponent(requestId)}`)),
  );
program
  .command('image-import <file>')
  .description('Import bounded original local image bytes through the shared writer')
  .action(async (file) => {
    if ((await fs.stat(file)).size > 32 * 1024 * 1024)
      throw new Error('Image must be at most 32 MiB.');
    const connection = await client();
    const snapshot = await connection.session();
    const { acquireImage } = await import('./asset-acquisition');
    print(
      await acquireImage(connection, {
        deckId: snapshot.deckId,
        name: path.basename(file),
        base64: (await fs.readFile(file)).toString('base64'),
      }),
    );
  });
program
  .command('redo <operationId>')
  .description('Redo using the operationId from an undo receipt and its saved preconditions')
  .requiredOption('--request-id <id>', 'stable request identity for identical retries')
  .action(async (operationId, options) =>
    print(
      await (await client()).request('/redo', {
        operationId,
        requestId: options.requestId,
        actor: 'huandeng-cli',
      }),
    ),
  );

program
  .command('init <directory>')
  .description('Create a complete new Project folder; refuses any existing target')
  .option('--title <title>', 'Project title; defaults to the new directory name')
  .action(async (directory, options) => {
    const project = await initializeProject(directory, { title: options.title });
    print({
      ...project,
      created: true,
      next: 'Open the returned entry in HUANDENG before editing through the shared writer.',
    });
  });
program
  .command('open <entry>')
  .description('Open a PPTD file or project folder in a local visual editor')
  .option('--port <port>', 'loopback port', '4850')
  .option('--read-only', 'inspect without initializing identities or writing source files')
  .option('--no-browser', 'keep the server running without opening a browser')
  .action(async (entry, options) => {
    const port = Number(options.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port.');
    const { launchHuandeng } = await import('./launch.ts');
    await launchHuandeng(entry, { ...options, port });
  });

program
  .command('companion')
  .description('Start a loopback-only tablet companion for one slide of the open Project')
  .requiredOption('--page <pageId>', 'exact stable slide ID from inspect')
  .option('--cert <path>', 'optional loopback TLS certificate PEM (requires --key)')
  .option('--key <path>', 'optional loopback TLS private key PEM (requires --cert)')

  .option(
    '--listen-port <port>',
    'fixed loopback port for a separately configured private reverse proxy',
  )
  .option('--browser-origin <https-origin>', 'exact trusted private HTTPS origin shown to tablet')
  .option('--proxy-key-file <path>', 'local file shared with the explicitly configured proxy')

  .action(
    async (options: {
      page: string;
      cert?: string;
      key?: string;
      listenPort?: string;
      browserOrigin?: string;
      proxyKeyFile?: string;
    }) => {
      if (!program.opts().entry || program.opts().url)
        throw new Error('Companion requires an explicit --entry and the open Project writer.');
      if (Boolean(options.cert) !== Boolean(options.key))
        throw new Error('Provide both --cert and --key, or neither.');
      const tls =
        options.cert && options.key
          ? {
              cert: await fs.readFile(options.cert),
              key: await fs.readFile(options.key),
            }
          : undefined;
      if (Boolean(options.browserOrigin) !== Boolean(options.proxyKeyFile))
        throw new Error('Provide both --browser-origin and --proxy-key-file.');
      const proxy =
        options.browserOrigin && options.proxyKeyFile
          ? {
              browserOrigin: options.browserOrigin,
              credential: (await fs.readFile(options.proxyKeyFile, 'utf8')).trim(),
            }
          : undefined;
      const port = options.listenPort === undefined ? undefined : Number(options.listenPort);
      const { startCompanion } = await import('./companion.ts');
      const companion = await startCompanion(await client(), options.page, {
        assets: fileURLToPath(new URL('../editor/companion/', import.meta.url)),
        tls,
        port,
        proxy,
      });
      print({
        event: 'companion-started',
        ...companion.scope,
        origin: companion.origin,
        ...(proxy ? { relayOrigin: companion.relayOrigin } : {}),
        commands: ['invite', 'revoke', 'stop'],
      });
      const io = createInterface({ input: process.stdin, terminal: false });
      const stop = () => {
        void companion.stop();
      };
      let actions = Promise.resolve();
      io.on('line', (line) => {
        actions = actions
          .then(async () => {
            switch (line.trim()) {
              case 'invite':
                print({ event: 'companion-invite', ...(await companion.issue()) });
                break;
              case 'revoke':
                companion.revoke();
                print({ event: 'companion-revoked' });
                break;
              case 'stop':
                stop();
                break;
              case '':
                break;
              default:
                print({ event: 'companion-usage', commands: ['invite', 'revoke', 'stop'] });
            }
          })
          .catch(() => {
            print({ event: 'companion-unavailable' });
            stop();
          });
      });
      io.once('close', stop);
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      try {
        await companion.closed;
      } finally {
        io.off('close', stop);
        io.close();
        process.stdin.pause();
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        print({ event: 'companion-stopped' });
      }
    },
  );

program
  .command('check <entry>')
  .description('Parse a PPTD without changing files')
  .action(async (entry) => {
    const { openPptdStore } = await import('./store.ts');
    const store = await openPptdStore({
      entryPath: await resolveProjectEntry(entry),
      readOnly: true,
    });
    try {
      const snapshot = store.getSnapshot();
      const elementTypes: Record<string, number> = {};
      for (const page of snapshot.pages)
        for (const element of page.data.elements)
          elementTypes[element.elementType] = (elementTypes[element.elementType] ?? 0) + 1;
      print({
        pageCount: snapshot.pages.length,
        size: snapshot.size,
        identityPersisted: snapshot.identityPersisted,
        writable: snapshot.writable,
        elementTypes,
        diagnostics: snapshot.diagnostics,
      });
    } finally {
      await store.close();
    }
  });
program
  .command('inspect [pageId]')
  .description('Read stable IDs, content, revisions and design intent')
  .action(async (pageId) => {
    const connection = await client();
    print(
      pageId
        ? await connection.request(`/pages/${encodeURIComponent(pageId)}`)
        : await connection.session(),
    );
  });
program
  .command('video-import <file>')
  .description('Import a local H.264 MP4 and PNG/JPEG poster through the active Project writer')
  .requiredOption('--poster <file>', 'PNG/JPEG poster frame')
  .action(async (file, options) => {
    if (
      (await fs.stat(file)).size > 64 * 1024 * 1024 ||
      (await fs.stat(options.poster)).size > 8 * 1024 * 1024
    )
      throw new Error('MP4 must be under 64 MiB and poster under 8 MiB.');
    const connection = await client();
    const snapshot = await connection.session();
    const { acquireVideo } = await import('./asset-acquisition.ts');
    print(
      await acquireVideo(connection, {
        deckId: snapshot.deckId,
        name: path.basename(file),
        base64: (await fs.readFile(file)).toString('base64'),
        poster: {
          name: path.basename(options.poster),
          base64: (await fs.readFile(options.poster)).toString('base64'),
        },
      }),
    );
  });
program
  .command('project-title <title>')
  .description(
    'Rename the open Project title through the shared writer; leaves its folder unchanged',
  )
  .option('--preview', 'return the transaction and its preview without applying')
  .action(async (title, options) => {
    const connection = await client();
    const snapshot = await connection.session();
    const transaction: TransactionRequest = {
      requestId: randomUUID(),
      deckId: snapshot.deckId,
      actor: 'huandeng-cli',
      expected: { manifest: snapshot.manifestRevision },
      operations: [{ op: 'project.title.set', title: projectTitle(title) }],
    };
    const preview = await connection.preview(transaction);
    print(
      options.preview
        ? { transaction, preview }
        : await connection.apply(transaction, preview.previewHash),
    );
  });
program
  .command('apply <transaction>')
  .description('Apply a JSON transaction file with expected revisions')
  .option('--preview-hash <hash>', 'bind the exact transaction returned by preview')
  .action(async (file, options) => {
    const request: TransactionRequest = JSON.parse(await fs.readFile(file, 'utf8'));
    print(await (await client()).apply(request, options.previewHash));
  });
program
  .command('preview <transaction>')
  .description('Preview a JSON transaction without saving or creating history')
  .action(async (file) => {
    const request: TransactionRequest = JSON.parse(await fs.readFile(file, 'utf8'));
    print(await (await client()).preview(request));
  });
program
  .command('propose <transaction>')
  .description('Submit an optional proposal for review in Editor Activity; does not save slides')
  .option('--title <title>', 'short title shown in the proposal inbox')
  .action(async (file, options) => {
    const transaction: TransactionRequest = JSON.parse(await fs.readFile(file, 'utf8'));
    const connection = await client();
    const preview = await connection.preview(transaction);
    const proposal = await connection.request('/proposals', {
      transaction,
      previewHash: preview.previewHash,
      title: options.title,
    });
    print({
      proposal,
      next: 'In the Editor, open Activity, then Review proposals. The project is unchanged until accepted.',
    });
  });
program
  .command('proposals [id]')
  .description('Read optional proposals without granting UI approval authority')
  .action(async (id) =>
    print(
      await (await client()).request(id ? `/proposals/${encodeURIComponent(id)}` : '/proposals'),
    ),
  );
program
  .command('guide [topic]')
  .description('Read the story or operations Agent guide without opening a project')
  .action(async (topic = 'story') => {
    const { agentGuide } = await import('./agent-guide.ts');
    process.stdout.write(`${agentGuide(topic).text}\n`);
  });
program
  .command('review <operationId>')
  .description(
    'Read exact saved-operation before/after with current-asset and theme provenance warnings',
  )
  .option('--page <pageId>', 'select an affected stable page ID')
  .action(async (operationId, options) =>
    print(
      await (await client()).request(
        queryPath(`/reviews/${encodeURIComponent(operationId)}`, { pageId: options.page }),
      ),
    ),
  );
program
  .command('history [pageId] [versionId]')
  .description('Read named page versions, document operations, or a historical page snapshot')
  .option('--operations', 'show granular page operations instead of named versions')
  .option('--diagnostics', 'show named checkpoint integrity diagnostics')
  .action(async (pageId, versionId, options) =>
    print(
      await (await client()).request(
        pageId
          ? `/pages/${encodeURIComponent(pageId)}/versions${versionId ? `/${encodeURIComponent(versionId)}` : options.operations ? '?view=operations' : options.diagnostics ? '?view=diagnostics' : ''}`
          : '/history',
      ),
    ),
  );
program
  .command('live-drawing <actionFile>')
  .description('Start, append, finish or cancel a live native Editor drawing via a JSON action')
  .action(async (file) =>
    print(
      await (await client()).request('/live-drawing', JSON.parse(await fs.readFile(file, 'utf8'))),
    ),
  );
program
  .command('activity [report]')
  .description('Read Project activity, or post a JSON task-stage report without editing slides')
  .action(async (file) => {
    const connection = await client();
    print(
      file
        ? await (await import('./activity-client.ts')).reportActivity(
            connection,
            JSON.parse(await fs.readFile(file, 'utf8')),
          )
        : await connection.request('/activity'),
    );
  });
program
  .command('project')
  .description('Read the project file tree')
  .action(async () => print(await (await client()).request('/project')));
program
  .command('story-project')
  .description('Read Main Story, sections, and all Presentation Slides in this project')
  .action(async () => print(await (await client()).request('/project-model')));
program
  .command('presentation <id>')
  .description('Resolve one Presentation Slides, including named page versions and local notes')
  .action(async (id) =>
    print(await (await client()).request(`/presentations/${encodeURIComponent(id)}`)),
  );
program
  .command('brief [pageId]')
  .description('Read scoped Story, exact occurrence context, page usages and current revisions')
  .option('--presentation <id>', 'scope the briefing to this presentation')
  .option('--occurrence <id>', 'identify the exact repeated or pinned occurrence')
  .action(async (pageId, options) =>
    print(
      await (await client()).request(
        queryPath('/story-briefing', {
          pageId,
          presentationId: options.presentation,
          occurrenceId: options.occurrence,
        }),
      ),
    ),
  );
program
  .command('quality')
  .description('Read advisory typography, background, divider and image-resolution checks')
  .option('--language <language>', 'en or zh-CN; otherwise inferred from authored text')
  .option('--presentation <id>', 'audit one exact presentation sequence, including pins')
  .option(
    '--require-section-dividers',
    'check that each non-front-matter Section starts with a title-only page',
  )
  .option(
    '--background <color>',
    'expected page background; explicit intent exceptions are retained',
  )
  .option('--max-title <size>', 'title upper bound at 960-wide scale')
  .option('--max-body <size>', 'body upper bound at 960-wide scale')
  .option('--gate <stage>', 'prototype or release: run canonical editorial gate')
  .option('--review-evidence <file>', 'JSON with revision-bound reviews and documented exceptions')
  .action(async (options) => {
    const report = await (await client()).request<DesignAuditReport>(
      queryPath('/design-audit', {
        language: options.language,
        presentationId: options.presentation,
        requireSectionDividers: options.requireSectionDividers,
        expectedBackground: options.background,
        maxTitleSize: options.maxTitle === undefined ? undefined : Number(options.maxTitle),
        maxBodySize: options.maxBody === undefined ? undefined : Number(options.maxBody),
      }),
    );
    if (!options.gate) {
      print(report);
      return;
    }
    if (!['prototype', 'release'].includes(options.gate))
      throw new Error('--gate accepts prototype or release.');
    const evidence = options.reviewEvidence
      ? (JSON.parse(
          await fs.readFile(options.reviewEvidence, 'utf8'),
        ) as Partial<AuthoringGateInput>)
      : {};
    const { assessAuthoringGate } = await import('./authoring-gate.ts');
    const gate = assessAuthoringGate(report, { ...evidence, stage: options.gate });
    print({ gate, report });
    if (gate.status !== 'ready-for-author') process.exitCode = 2;
  });
program
  .command('assets')
  .description('List project assets and current Main-page usages; honor hasMore and truncated')
  .option('--query <text>', 'search file paths, original image names and page labels')
  .option('--filter <kind>', 'all, used, unused or missing', 'all')
  .option('--page <id>', 'filter by stable Main page UUID')
  .option('--offset <number>', 'number of matching assets to skip', '0')
  .option('--limit <number>', 'page size from 1 to 200', '100')
  .action(async (options) =>
    print(
      await (await client()).request(
        queryPath('/assets', {
          query: options.query,
          filter: options.filter,
          pageId: options.page,
          offset: options.offset,
          limit: options.limit,
        }),
      ),
    ),
  );
program
  .command('record-version <pageId> <requestFile>')
  .description(
    'Record a named page milestone; JSON supplies label, requestId and current revisions',
  )
  .action(async (pageId, requestFile) => {
    const request = JSON.parse(await fs.readFile(requestFile, 'utf8'));
    print(
      await (await client()).request(`/pages/${encodeURIComponent(pageId)}/checkpoints`, request),
    );
  });
program
  .command('story <pageId> <intentFile>')
  .alias('frame')
  .description('Record agent intent from JSON, with requestId and expectedMetadataRevision')
  .action(async (pageId, intentFile) => {
    const intent = JSON.parse(await fs.readFile(intentFile, 'utf8'));
    print(await (await client()).request('/story', { ...intent, pageId }));
  });
program
  .command('restore <pageId> <versionId> <requestFile>')
  .description('Restore a page version; JSON supplies requestId and current expected revisions')
  .action(async (pageId, versionId, requestFile) => {
    const request = JSON.parse(await fs.readFile(requestFile, 'utf8'));
    print(
      await (await client()).request(`/pages/${encodeURIComponent(pageId)}/restore`, {
        ...request,
        versionId,
      }),
    );
  });
program
  .command('revert <operationId>')
  .description('Undo an operation if its post-revisions still match')
  .action(async (operationId) =>
    print(await (await client()).request('/undo', { operationId, actor: 'cli' })),
  );
program
  .command('selection')
  .description('Read the current visual selection')
  .action(async () => print(await (await client()).request('/selection')));
program
  .command('render [pageId]')
  .description('Render a frozen committed page to PNG')
  .option('--presentation <id>', 'render from this presentation')
  .option('--occurrence <id>', 'render the exact repeated or pinned occurrence')
  .option(
    '--include-hidden',
    'include hidden pages when composing Cut layers for this explicit page',
  )
  .option('--include-cut', 'include saved Cut Desk layers')
  .option('--expected-version <id>', 'require this pinned version, or live')
  .action(async (pageId, options) =>
    print(
      await (await client()).request('/render', {
        pageId,
        presentationId: options.presentation,
        occurrenceId: options.occurrence,
        includeHidden: options.includeHidden === true,
        includeCut: options.includeCut === true,
        expectedVersionId: expectedVersion(options.expectedVersion),
      }),
    ),
  );
program
  .command('export <format>')
  .description('Export PDF/PPTX/PNG, or start an entire editable Project ZIP job')
  .option('--presentation <id>', 'export one Presentation Slides instead of Main Slides')
  .option('--page <id>', 'PNG only: export this exact source page')
  .option('--occurrence <id>', 'PNG only: export the exact repeated or pinned occurrence')
  .option('--include-cut', 'include saved Cut Desk layers; not applicable to whole-project ZIP')
  .option(
    '--expected-version <id>',
    'PNG only: require this exact Presentation occurrence version, or live',
  )
  .option('--include-hidden', 'include hidden slides in the exported collection')
  .action(async (format, options) =>
    print(
      await (await client()).request('/export', {
        format,
        ...(options.presentation ? { presentationId: options.presentation } : {}),
        ...(options.page ? { pageId: options.page } : {}),
        ...(options.occurrence ? { occurrenceId: options.occurrence } : {}),
        ...(options.includeHidden ? { includeHidden: true } : {}),
        ...(options.includeCut ? { includeCut: true } : {}),
        ...(options.expectedVersion !== undefined
          ? { expectedVersionId: expectedVersion(options.expectedVersion) }
          : {}),
      }),
    ),
  );
program
  .command('video')
  .description('Start a deterministic silent H.264 MP4 export')
  .option('--include-hidden', 'include hidden slides in the exported collection')
  .option('--presentation <id>', 'export the saved presentation order')
  .option('--page <id>', 'export only this source page')
  .option('--occurrence <id>', 'export the exact repeated or pinned appearance')
  .option('--include-cut', 'include saved Cut Desk layers')
  .option('--expected-version <id>', 'require this pinned version, or live')
  .option('--resolution <height>', '720 or 1080', '720')
  .option('--fps <fps>', '24 or 30', '30')
  .option('--static-ms <ms>', 'duration of each page without a timeline', '3000')
  .option('--end-hold-ms <ms>', 'hold at each animation endpoint', '1000')
  .option('--cue-hold-ms <ms>', 'extra hold at each presentation cue', '0')
  .action(async (options) =>
    print(
      await (await client()).request('/video', {
        presentationId: options.presentation,
        pageId: options.page,
        includeHidden: options.includeHidden === true,
        occurrenceId: options.occurrence,
        includeCut: options.includeCut === true,
        expectedVersionId: expectedVersion(options.expectedVersion),
        resolution: Number(options.resolution),
        fps: Number(options.fps),
        staticDurationMs: Number(options.staticMs),
        endHoldMs: Number(options.endHoldMs),
        cueHoldMs: Number(options.cueHoldMs),
      }),
    ),
  );
program
  .command('export-status <jobId>')
  .description('Read archive or video progress and the completed artifact URL')
  .action(async (id) =>
    print(await (await client()).request(`/exports/${encodeURIComponent(id)}/status`)),
  );
program
  .command('export-cancel <jobId>')
  .description('Cancel an active archive or video export')
  .action(async (jobId) => print(await (await client()).request('/exports/cancel', { jobId })));
program
  .command('checkpoint <message>')
  .description('Commit only known deck files from a clean Git baseline')
  .action(async (message) => print(await (await client()).request('/checkpoint', { message })));
program
  .command('mcp')
  .description('Serve HUANDENG Plugin tools over stdio, attached to the active writer')
  .action(async () => {
    const { startMcp } = await import('./mcp.ts');
    await startMcp(program.opts());
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const issue = error as Error & { code?: string; details?: unknown };
  process.stderr.write(
    `${JSON.stringify({
      code: issue.code ?? 'HUANDENG_ERROR',
      message: issue.message,
      details: issue.details,
    })}\n`,
  );
  process.exitCode = 1;
});
