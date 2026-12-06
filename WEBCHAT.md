# HUANDENG Editor

## Objective

Deliver a local presentation editor in which the author keeps one editable PPTD
Project: native objects, original figures, Story, Notes, versions and
Presentations. The Editor, CLI and Agent work on that same Project, not on
three save formats or independent writers.

## Read these first

- [README](README.md) for the product and supported exports; [repository rules](AGENTS.md)
  for source, authoring and release authority.
- [Product delivery](docs/EDITOR-DELIVERY.md) for the complete Editor, developer
  and packaging acceptance lanes.
- [Backend delivery contract](docs/BACKEND-DELIVERY.md) for supported entrypoints,
  acceptance evidence and paused work. Identify the revision you are testing;
  a Windows package identifies its source in `huandeng-build.json`. A checkout's
  HEAD, an installed application and a new package are separate evidence.
- [Project model](docs/PROJECTS.md), [on-disk format](docs/PROJECT-FOLDERS.md) and
  [Story](docs/STORY.md) for authoring and persistence. [SPEC](docs/SPEC.md) has the
  architecture and roadmap; it is not a claim that every proposed feature ships.
- [HUANDENG Story skill](plugins/huandeng/skills/huandeng-story/SKILL.md) and the
  [generated Editorial Standard](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md)
  for slide work. Edit the standard's canonical JSON only. For actual authoring,
  inspect the exact Project and rendered pages in the Editor before exports.
- [Release policy](docs/RELEASE-POLICY.md), [Windows installation](docs/WINDOWS-INSTALL.md),
  [0.24 editorial gate](docs/EDITORIAL-GATE-V024.md), and
  [published history](docs/HANDOFF-V0231.md). Older validation and handoffs describe
  their recorded artifacts, not the current installed build.

## Product invariants

- The manifest, independent .page files and original media are authoritative.
  Keep IDs, unknown fields, comments, line endings, layout, order and original
  assets. Main owns pages, Sections are flat, and Presentations reference
  occurrences with their own Notes and optional read-only named-version pins.
- One live writer per Project. GUI/CLI/Agent share expected revisions,
  request-ID idempotency, locked atomic saves, journal recovery and Undo. Retain
  editing drafts and receipts on failures. Named versions are explicit, portable
  and separate from autosave, Undo and Git. Agent preview rules and explicit
  human proposal approval use the real saved state.
- Asset paths and exact bytes matter. Missing-image repair targets a usage,
  not every matching image. Drafts and named versions may still use assets
  absent from Main. Derivatives do not replace media originals. Full persisted
  scans, revision checks and buffer bounds are not optional performance knobs.
- Retain keyboard focus scopes and native input behavior. Preview and show
  share playback over one persisted timeline. Repeated occurrences reset
  playback; first frames and read-only pins are version-specific. Static formats
  export the base state; video has separate encoder and timing limits.
- Files in `examples/` and pre-existing research/private fixtures are not
  disposable QA inputs. The [example handoff](docs/HANDOFF-FINAL-EXAMPLES.md)
  records frozen variants, author decisions and evidence. Prefer generated test
  Projects, isolated profiles and exact binary/bridge identities for checks.

## Work and publish

Use a separate clean checkout when the original is dirty. Build with the frozen
lockfile and compare actual outputs rather than trusting a version label. Commit
coherent local work, with release and handoff records for a significant
authorized milestone. Do not push upstream, npm-publish, or change user files,
accounts, native integrations or release state as part of a local verification.
Keep opt-in previews, paused device work and historical evidence distinct from
supported product paths.
