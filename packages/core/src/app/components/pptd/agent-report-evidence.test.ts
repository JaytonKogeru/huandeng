import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ActivityEvent } from '../../../pptd/activity';
import { AgentEvidenceRows, AgentReportEvidence } from './agent-report-evidence';

function event(
  sequence: number,
  source: ActivityEvent['source'],
  deckId = 'test-project',
): ActivityEvent {
  return {
    sequence,
    source,
    deckId,
    actor: 'Synthetic client',
    epoch: 'test-epoch',
    requestId: `request-${sequence}`,
    sessionId: 'test-session',
    taskId: 'test-task',
    timestamp: '2026-11-09T00:00:00Z',
    status: 'running',
    summary: 'Explicit report',
  };
}

describe('Agent setup observed report', () => {
  it('keeps multiple assistant sessions visible and never upgrades reports into presence', () => {
    const first = {
      ...event(1, 'client'),
      actor: 'Claude',
      sessionId: 'one',
      summary: 'Older report',
    };
    const newer = { ...first, sequence: 4, summary: 'Updated report' };
    const second = { ...event(2, 'client'), actor: 'DeepSeek', sessionId: 'two' };
    const another = { ...event(3, 'client'), actor: 'Claude', sessionId: 'three' };
    const events = [first, newer, second, another, event(5, 'writer'), event(6, 'client', 'other')];
    const html = renderToStaticMarkup(
      createElement(AgentEvidenceRows, { events, deckId: 'test-project' }),
    );
    expect(html).toContain('DeepSeek');
    expect(html).toContain('Updated report');
    expect(html).not.toContain('Older report');
    expect(html.match(/data-hd-client-report/g)).toHaveLength(3);
    expect(html).toContain('Reported: running');
    expect(html).toContain('not a live connection or execution check');
    expect(html).not.toContain('Connected clients');
  });

  it('keeps exact reported and saved receipt actions separate and avoids absence claims on storage error', () => {
    const reported = {
      ...event(1, 'client'),
      operationIds: ['client-claim'],
      pageIds: ['page-id'],
    };
    const saved = {
      ...event(2, 'writer'),
      operationId: 'actual-save',
      status: 'completed' as const,
    };
    const html = renderToStaticMarkup(
      createElement(AgentEvidenceRows, {
        events: [reported, saved, { ...event(3, 'writer'), status: 'failed' }],
        deckId: 'test-project',
        pageLabels: { 'page-id': 'AB2C' },
        onReview: () => {},
      }),
    );
    expect(html).toContain('data-hd-reported-receipt="client-claim"');
    expect(html).toContain('data-hd-saved-receipt="actual-save"');
    expect(html).toContain('AB2C');
    expect(html).toContain('Save completed');
    expect(html).toContain('Save failed');
    const unavailable = renderToStaticMarkup(
      createElement(AgentEvidenceRows, {
        events: [],
        deckId: 'test-project',
        historyUnavailable: true,
      }),
    );
    expect(unavailable).not.toContain('No client report recorded yet');
    expect(unavailable).not.toContain('No saved change recorded yet');
  });

  const panel = (events: ActivityEvent[] | null, deckId: string, error: string | null = null) =>
    renderToStaticMarkup(
      createElement(AgentReportEvidence, {
        deckId: 'test-project',
        activity: {
          snapshot: events
            ? { deckId, events, epoch: 'test-epoch', sequence: 40, retainedLimit: 300 }
            : null,
          connected: error === null,
          error,
          refresh: () => {},
        },
      }),
    );

  it('does not show another Project’s snapshot while the current Project loads', () => {
    const html = panel([event(40, 'client', 'other-project')], 'other-project', 'Other error');
    expect(html).toContain('Reading recent client reports');
    expect(html).not.toContain('Explicit report');
    expect(html).not.toContain('Other error');
  });

  it('keeps shared saved changes and current reports distinct', () => {
    const older = { ...event(10, 'client'), summary: 'Older report' };
    const newer = { ...event(20, 'client'), summary: 'Newer report' };
    const saved = { ...event(30, 'writer'), operationId: 'writer-only-receipt' };
    const events = [older, saved, newer];
    const html = panel(events, 'test-project');
    expect(html).toContain('Newer report');
    expect(html).not.toContain('Older report');
    expect(html.match(/data-hd-client-report/g)).toHaveLength(1);
    expect(events).toEqual([older, saved, newer]);
  });

  it('shows read errors without claiming reports are absent and keeps retained reports', () => {
    const error = 'The previous activity log could not be read.';
    const unavailable = panel(null, 'test-project', error);
    expect(unavailable).toContain(error);
    expect(unavailable).not.toContain('Reading recent client reports');
    expect(unavailable).not.toContain('No client report recorded yet');
    expect(unavailable).not.toContain('No saved change recorded yet');
    expect(panel([event(20, 'client')], 'test-project', error)).toContain('Explicit report');
  });
});
