# HUANDENG Editor

Deliver one editable PPTD Project shared by the Editor, CLI and Agent: native
objects, original figures, Story, Notes, versions and Presentations.

## Working context

Use [AGENTS.md](AGENTS.md) for project judgment and scoped reading.
Executable commands live in [package.json](package.json); observed durability
requirements and their regression checks are indexed in
[engineering contracts](docs/engineering-contracts.json).
Use [backend delivery](docs/BACKEND-DELIVERY.md) and
[Editor delivery](docs/EDITOR-DELIVERY.md) for acceptance lanes.

For authoring, read the target Project and its rendered pages, then consult
[Story](docs/STORY.md), [project format](docs/PROJECT-FOLDERS.md), and the
[HUANDENG Story skill](plugins/huandeng/skills/huandeng-story/SKILL.md).
The [SPEC](docs/SPEC.md) includes proposals; it is not a shipped-feature list.

## Evidence and ownership

A checkout, an installed application and a new package may contain different
code. Identify the tested artifact from its actual build record.
The author's Projects and frozen examples are evidence, not disposable fixtures.
Use generated Projects and isolated profiles for checks.

Historical audits, failed attempts and negative results remain accessible through
[the context index](docs/agent-context-inventory.json). Hypotheses stay provisional.
Publication follows [release policy](docs/RELEASE-POLICY.md).
The longer v0.28.1 guide is preserved at Git commit `71744169:WEBCHAT.md`.
