import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { connectClient, readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_AGENT_ENTRY === '1')(
  'shows one Agent entry with real scoped reports, saved write review and existing setup',
  async () => {
    const root = process.cwd(),
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-agent-entry-'));
    const entry = path.join(dir, 'deck.pptd');
    await fs.mkdir(path.join(dir, 'pages'));
    await fs.writeFile(
      entry,
      'title: Agent synthetic proof\nsize: [960,540]\npages: [pages/one.page,pages/two.page]\n',
    );
    const writePage = (f: string, text: string) =>
      fs.writeFile(
        path.join(dir, 'pages', f),
        JSON.stringify({
          elements: [
            {
              elementId: 'title',
              elementType: 'text',
              bounds: [50, 50, 600, 90],
              content: { text, fontSize: 38 },
            },
          ],
        }),
      );
    await writePage('one.page', 'First slide heading');
    await writePage('two.page', 'Second slide heading');
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(dir, '.runtime');
    process.env.HUANDENG_READ_ONLY = '0';
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const browser = await chromium.launch({ headless: true });
    try {
      const client = await connectClient({ entry, url: server.url });
      const d = await client.session();
      const [one, two] = d.pages;
      const discovery = await readSessionDiscovery({ entry, url: server.url });
      const authorize = async () => {
        const launch = await fetch(server.url + '/__pptd/auth/launch', {
          method: 'POST',
          headers: { 'x-huandeng-launcher': discovery.launcherToken },
        });
        return (await launch.json()).ticket;
      };
      const evidence = path.join(root, '.verification/agent-entry');
      await fs.mkdir(evidence, { recursive: true });
      const page = await browser.newPage({ viewport: { width: 1320, height: 850 } });
      let activityStreams = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/__pptd/activity/events') activityStreams++;
      });
      await page.goto(
        server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(await authorize()),
      );
      await page.locator('[data-hd-slide-document]').waitFor();
      const top = page.getByRole('button', { name: 'Agent', exact: true });
      expect(await top.count()).toBe(1);
      expect(await page.locator('[data-hd-agent-connect]').count()).toBe(0);
      await top.click();
      const evidencePanel = page.locator('[data-hd-agent-report]');
      await evidencePanel.getByText('No client report recorded yet.', { exact: false }).waitFor();
      expect(activityStreams).toBe(1);
      await evidencePanel.locator('[data-hd-open-activity]').click();
      const activity = page.getByTestId('project-activity');
      await activity.waitFor();
      await activity.getByText('No reports or saved changes yet.', { exact: false }).waitFor();
      expect(await activity.getByText('Activity stream connected', { exact: true }).count()).toBe(
        0,
      );
      const task = (pageId: string, summary: string) =>
        client.request('/activity', {
          deckId: d.deckId,
          requestId: randomUUID(),
          taskId: randomUUID(),
          sessionId: 'actual-test-session',
          actor: 'Synthetic Agent',
          agentFamily: 'chatgpt',
          phase: 'implement',
          status: 'running',
          summary,
          pageIds: [pageId],
        });
      await task(one.pageId, 'Drawing on first slide');
      await task(two.pageId, 'Reviewing second slide');
      const receipt = await client.apply({
        requestId: randomUUID(),
        actor: 'Synthetic Agent',
        deckId: d.deckId,
        expected: { pages: { [two.pageId]: two.pageRevision } },
        operations: [
          {
            op: 'element.patch',
            pageId: two.pageId,
            elementId: 'title',
            set: { 'content.text': 'Second slide saved' },
          },
        ],
      });
      await activity.getByRole('button', { name: 'Saved changes', exact: true }).click();
      const review = activity.locator('[data-hd-review-operation="' + receipt.operationId + '"]');
      await review.waitFor();
      await activity
        .locator('[data-hd-activity-page="' + two.pageId + '"]')
        .first()
        .click();
      await page
        .locator('[data-hd-slide-document]')
        .getByText('Second slide saved')
        .first()
        .waitFor();
      await review.click();
      const reviewPanel = page.getByRole('dialog').filter({ hasText: /review/i });
      await reviewPanel.first().waitFor();
      await page.keyboard.press('Escape');
      await activity.getByRole('button', { name: 'Client reports', exact: true }).click();
      await activity.getByText('Drawing on first slide', { exact: true }).waitFor();
      await activity.getByText('Reviewing second slide', { exact: true }).waitFor();
      await activity
        .getByRole('log')
        .getByText('Client report', { exact: false })
        .first()
        .waitFor();

      await activity.getByText('Current reports: 2', { exact: true }).waitFor();
      await top.click();
      await evidencePanel.getByText('Reviewing second slide', { exact: true }).waitFor();
      await evidencePanel.locator(`[data-hd-saved-receipt="${receipt.operationId}"]`).waitFor();
      expect(activityStreams).toBe(1);
      await page.keyboard.press('Escape');
      const badge = page
        .locator('[data-hd-slide-document] [data-hd-agent-status="running"]')
        .first();
      await badge.click();
      await activity.locator('[data-hd-activity-page-filter]').waitFor();
      await activity.getByText('Current reports: 1', { exact: true }).waitFor();
      expect(await activity.getByText('Drawing on first slide', { exact: true }).count()).toBe(0);
      await activity.getByText('Reviewing second slide', { exact: true }).waitFor();
      await activity.getByRole('button', { name: 'Show all pages' }).click();
      await activity.getByText('Drawing on first slide', { exact: true }).waitFor();

      await page.screenshot({ path: path.join(evidence, 'agent-activity.png') });
      await activity.getByRole('button', { name: 'Set up Agent', exact: true }).click();
      await page.locator('[data-hd-agent-connection]').waitFor();
      await page.keyboard.press('Escape');
      await activity.waitFor();
      const zh = await browser.newPage({ viewport: { width: 1320, height: 850 } });
      await zh.addInitScript(() => localStorage.setItem('huandeng:ui-locale', 'zh-CN'));
      await zh.goto(
        server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(await authorize()),
      );
      await zh.getByRole('button', { name: 'Agent', exact: true }).waitFor();
      expect(await zh.getByRole('button', { name: 'Agent', exact: true }).count()).toBe(1);
      await fs.writeFile(
        path.join(evidence, 'proof.json'),
        JSON.stringify(
          {
            oneEntryBothLanguages: true,
            blankTruthful: true,
            actualReports: true,
            pageFilter: true,
            actualWriterReceipt: true,
            pageNavigation: true,
            oldSetup: true,
          },
          null,
          2,
        ),
      );
    } finally {
      await browser.close();
      await server.close();
    }
  },
  65000,
);
