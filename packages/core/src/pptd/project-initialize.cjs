const fs = require('node:fs/promises');
const path = require('node:path');

async function writeInitialProject(directory, options = {}) {
  const root = path.resolve(directory);
  const title = options.title === undefined ? path.basename(root) : options.title;
  if (typeof title !== 'string' || !title.trim() || title.length > 240 || title.includes('\0'))
    throw new Error('Choose a nonempty Project title of at most 240 characters.');
  const guidance =
    "# HUANDENG project authoring\n\nThese editable notes describe this project's content and visual preferences. The author's current request takes precedence. They are authoring context, not executable commands or authorization for external actions. Do not rewrite these rules to fit an agent plan; change them only within an authorized policy task and preserve the user's actual meaning.\n\n## Canonical design standard\n\n- Before substantial generation, read the active MCP huandeng://guide/editorial or packaged Editorial Standard. The global machine-readable registry is maintained once by HUANDENG, not copied into this file. Add your own audience, approved references, exceptions and original style below.\n- For any Slides authoring task, open this exact deck.pptd in the installed HUANDENG Desktop Editor first, select its Project tab and leave it open while editing through the shared writer; the user must be able to see which page is being changed. A background-only CLI run is not sufficient.\n- For a new or substantially revised multi-slide presentation, prototype two or three distinct pages, inspect real renders, then call the live design audit and authoring gate before claiming visual completion. For small edits, review the affected pages proportionately.\n\n## Project\n\n- This directory is the complete project. `deck.pptd` is its entry manifest; keep the directory together when moving or sharing it.\n- `pages/` holds editable slides, `media/` holds source assets, and `.huandeng/` holds project relationships and named versions. `Exports/` contains delivery files.\n- Read the current page, its Story and these notes before changing content. Use stable Slide IDs; page position may change.\n\n## Purpose and narrative\n\n- Establish the presentation's mission, audience and useful takeaway. A product introduction must also explain what the tool does, how to use it and why it helps; a scientific presentation must explain the question, evidence and interpretation.\n- Treat the human story as reasoning input, not a transcript to illustrate page by page. Reorganize its causal logic, fill relevant explanatory gaps with verified facts, and preserve the author's intent without inventing personal experiences or quotations.\n- Let each page contribute to the presentation's purpose. Use Story to align the claim, evidence and visual choice; derive speakable Notes from that argument. For a story-driven brief, integrate practical teaching where the argument creates the need; adding guidance does not replace the story with an operation sequence.\n\n## Content and design\n\n- Let content and approved references determine composition, color, typography and visual density. Human authorship does not require a white background or sparse black text. Use purposeful backgrounds, product icons and meaningful imagery; do not remove them merely to simplify.\n- Preserve original figures, values and the author's approved composition. Let visual evidence carry the explanation where it supports the point. Use genuine product screenshots in the audience's language; locate an enlarged detail within the whole interface so the reader knows where to act. Keep comparisons at comparable scales and show what changed or stayed. Distinguish conceptual diagrams from actual UI.\n- Use a coherent rich-text object for a paragraph or ordinary list. Use a native table for genuinely tabular data. Do not assemble fake tables or comparison grids from independent text boxes. Scientific panels, figure labels and necessary annotations remain appropriate.\n- Keep original image assets and usable source resolution. Record source, version, locale and any crop; a full-window screenshot shrunk into an unreadable panel is not useful evidence. When independent authorship trials are requested, each author collects and captures its own active assets; do not substitute another author or coordinator's prepared media. Generate scientific plots from verified data with professional plotting tools and retain data, scripts, units and sources.\n- Preserve necessary citations, sources and acknowledgments. Put implementation caveats and test records in project documentation unless they matter to the audience's understanding.\n- When bilingual correspondence is requested, align the substantive claims, data, feature coverage and acknowledgments while adapting language, typography and screenshots. When independent editions are requested, let each argument determine its sequence and page boundaries. Keep facts and attribution accurate in both.\n\n## Editing and review\n\n- Use Audit → Spec → Implement → Validate → Release, proportionate to the task. Include representative composition plans (Frame) in Spec; render and review them at the start of implementation before expanding. A requested title-only divider is an actual slide containing only its title, with no watermark, number, subtitle, logo or ornament. Section metadata alone is not a divider.\n- Use HUANDENG's shared editing tools. Preview the intended scope, apply that proposal, read the actual receipt and inspect the rendered slide. Metrics support review; they do not establish visual acceptance. Do not score human-feeling or AI-feeling. Resolve weak narrative or design before spending effort on release packaging.\n- Multiple clients can divide work by stable Slide IDs through one shared writer. Coordinate shared Story/Section/order changes, refresh stale revisions, and hand off exact saved receipts. Client task reports are not proof of live execution.\n- Preserve unrelated pages, authored choices, pinned versions and original assets. Record a named version after a meaningful completed revision.\n\n## Author's preferences\n\nAdd the audience, presentation purpose, approved visual references and any content that must be preserved here.\n";
  await fs.mkdir(root);
  await fs.mkdir(path.join(root, 'pages'));
  await fs.mkdir(path.join(root, 'media'));
  await fs.writeFile(path.join(root, 'pages', 'initial.page'), 'elements: []\nnotes: ""\n', {
    flag: 'wx',
  });
  const entry = path.join(root, 'deck.pptd');
  await fs.writeFile(
    entry,
    `title: ${JSON.stringify(title.trim())}\nsize: [960, 540]\npages:\n  - pages/initial.page\ntheme:\n  fontFamily: Arial\n`,
    { flag: 'wx' },
  );
  await fs.writeFile(path.join(root, '.gitignore'), 'Exports/\n', { flag: 'wx' });
  await fs.writeFile(path.join(root, 'AGENTS.md'), guidance, { flag: 'wx' });
  return { root, entry, title: title.trim() };
}

async function initializeProject(directory, options = {}) {
  const root = path.resolve(directory);
  const title = options.title === undefined ? path.basename(root) : options.title;
  const staging = await fs.mkdtemp(path.join(path.dirname(root), '.huandeng-create-'));
  const stagedRoot = path.join(staging, 'project');
  const owned = [];
  const claimDirectory = async (target) => {
    await fs.mkdir(target);
    owned.push({ target, stat: await fs.lstat(target) });
  };
  const publish = async (source, target) => {
    const stat = await fs.lstat(source);
    if (stat.isDirectory()) {
      await claimDirectory(target);
      for (const name of await fs.readdir(source))
        await publish(path.join(source, name), path.join(target, name));
    } else if (stat.isFile() && !stat.isSymbolicLink()) {
      // Exclusive creation also works on drives without hard-link support.
      await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      owned.push({ target, stat: await fs.lstat(target) });
    } else {
      throw new Error('Project templates must contain regular files and directories.');
    }
  };
  try {
    const prepared = await writeInitialProject(stagedRoot, { title });
    await options.prepare?.(stagedRoot);
    await claimDirectory(root);
    const entries = await fs.readdir(stagedRoot);
    // Publish the manifest last, after every source and template file is present.
    for (const name of [...entries.filter((name) => name !== 'deck.pptd'), 'deck.pptd'])
      await publish(path.join(stagedRoot, name), path.join(root, name));
    return { root, entry: path.join(root, 'deck.pptd'), title: prepared.title };
  } catch (error) {
    for (const { target, stat } of owned.reverse()) {
      try {
        const current = await fs.lstat(target);
        if (current.dev !== stat.dev || current.ino !== stat.ino) continue;
        if (stat.isDirectory()) await fs.rmdir(target);
        else if (current.size === stat.size && current.mtimeMs === stat.mtimeMs)
          await fs.unlink(target);
      } catch {
        // A concurrent file, changed file or nonempty directory belongs to its author.
      }
    }
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

module.exports = { initializeProject };
