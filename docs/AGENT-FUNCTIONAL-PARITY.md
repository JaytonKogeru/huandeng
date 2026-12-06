# Programmatic HUANDENG operations

HUANDENG v0.29 provides typed access to saved document operations and a connected Editor's actual controls. Human UI and Agent commands share document services, authoring helpers, Paint engine, history and close guards. Natural-language conversation is outside this interface.

## Discover the current contract

Use `huandeng_capabilities` with no arguments for a compact summary and the actual connected Editor identities. Load a domain when needed:

| Domain | Returned contract |
| --- | --- |
| `document` | Writer transaction and operation schemas, including Project, Cut and timeline data |
| `authoring` | Plans for grouping, geometry, ordering, text and tables |
| `editor` | Live renderer commands, native Desktop controls and the request envelope |
| `paint` | Actual embedded engine operation schemas |
| `project` | Checkpoints, diagnostics, file preview, recovery and asset services |
| `coverage` | Source-linked semantic action inventories, permissions and verification entry points |

The complete writer schema is also the MCP resource `huandeng://schema/operations`. The default tool list contains a compact operation index rather than repeating the full document schema in every transaction tool. These schemas are generated from executable modules; documentation does not maintain a second parameter list.

The coverage index is an implementation map. Its overlapping categories and referenced test files do not establish a percentage or claim that every interaction combination has been tested.

## Saved document work

Read current IDs and revisions using `huandeng_context` and `huandeng_page_read`. An `huandeng_authoring_plan` request returns the exact transaction, resulting selection and writer preview. Send that unchanged transaction and `preview.previewHash` to `huandeng_apply`.

Raw transactions remain available for native objects, page structure, speaker notes, Project stories and presentations, Cut layers, timeline/build data and other writer operations. They pass through the same compare-and-swap validation and durable operation journal used by the Editor.

A whole-project checkpoint uses every active Main page's **renderRevision** in `expected.pages`. An ordinary document transaction uses the affected pages' **pageRevision**. Render revisions also identify referenced image content; these are intentionally different contracts.

## Live Editor work

List clients with:

```json
{ "action": "clients" }
```

Then call `huandeng_editor` with an explicit target and a typed command:

```json
{
  "action": "execute",
  "request": {
    "requestId": "<new stable UUID>",
    "deckId": "<selected Project>",
    "epoch": "<current writer epoch>",
    "clientId": "<returned live Editor>",
    "command": {
      "type": "workspace.set",
      "view": "notes"
    }
  }
}
```

The result is a receipt. `queued` and `running` are intermediate states. Read it with `{ "action": "receipt", "requestId": "…" }`. Reusing the same request ID and identical payload retrieves the same execution; changed payloads are rejected. A delivered command that loses its renderer or acknowledgement becomes `indeterminate`, and is not automatically executed again. Reconcile the actual document/UI state before deciding how to proceed.

Writer commits and live renderer updates are separate acknowledgements. Before a live command depends on newly written objects, observe the renderer's page revision through `state.read` and bind the command's optional `expected.pageId`/`expected.pageRevision` to that state. A mismatch fails before dispatch.

Native window state includes actual visibility and content dimensions. An explicit Desktop `restore` waits for a visible, non-minimized window with a nonzero content area; failure to reach that state is reported, not acknowledged as completion. A saved window rectangle alone does not establish that its renderer is visible.

Ordinary live commands acknowledge committed UI state. Closing another Project waits for the actual guarded result. A terminal close of the calling Project or whole window returns acceptance before destroying its renderer; confirm completion using project discovery or the native process. Acceptance alone does not mean a draft guard allowed closure. Read `ready`, `loading`, `blockers` and `uiError` for availability and any deferred refusal.

Editor command receipts are retained in memory for the current writer epoch; they are separate from the durable document operation journal. Input queues, leases, retained results and command payloads are bounded. Large result bodies may expire while their receipt identity, status and digest remain. The broker refuses excess work rather than evicting an old request identity and allowing replay.

## Paint and media

`paint.open` targets an exact Main page and optional saved artwork ID. The returned Paint state contains its current `paintRevision`, live layers and executable command schema. Draft mutations include `expectedPaintRevision`; stale revisions fail before changing the canvas.

Paint commands call the pinned Klecks engine's brush, layer, filter and history APIs. Saving uses the ordinary Editor save callback, writer receipt and document Undo path. PNG is the rendered asset; PSD retains editable layers. A dirty or ambiguous canvas is protected when closing.

Live video commands name the exact page, element and preview/presentation scope. They control registered native media components and report actual metadata, playback and seek state. They do not locate arbitrary DOM nodes or evaluate supplied code.

## CLI

The same contracts are available through the bundled CLI:

```sh
huandeng --entry <project> capabilities --domain coverage
huandeng --entry <project> authoring-plan <request.json>
huandeng --entry <project> project-action <request.json>
huandeng --entry <project> editor clients
huandeng --entry <project> editor execute <request.json>
huandeng --entry <project> editor receipt <request-id>
```

Read `--help` for imports, history, exports and existing writer commands. PNG/MP4 support exact occurrence scope; an expected pinned/live version requires a specific Presentation occurrence. PDF/PPTX export collections and reject single-page/occurrence/version options. ZIP archives the complete Project and rejects slide/video scope options.

## Authority and environment

An Agent can invoke application functions within the existing Project authority. It cannot approve its own proposal, mint UI credentials, grant a device pairing or bypass an operating-system permission prompt. Native windows and real Paint/media runtime controls require the corresponding live host; an offline writer has no such renderer.

Transient uncommitted human text fields remain owned by their active editor. Programmatic saved-data changes do not synthesize keystrokes into those drafts. Structured blockers, revision conflicts and read-only errors make unavailable actions explicit.

## Executable evidence

- `authoring-capabilities.test.ts` and `desktop-capabilities.test.ts` check command coverage, source anchors and referenced checks.
- `operation-schema.test.ts` and command-contract tests check executable discovery and validation.
- `editor-control*.test.ts` and `functional-parity.http.test.ts` exercise ownership, request identity, bounded results, failure transitions and real MCP/writer paths.
- `editor-control-commit.browser.test.ts` verifies actual React commit acknowledgement.
- `packages/core/scripts/verify-paint-commands.mjs` executes every advertised Paint family against the real pinned engine. Its small host stubs only the external save acknowledgement.
- `scripts/verify-agent-parity.mjs` drives actual Electron through public MCP/CLI, verifies saved document state, PNG/PSD hashes and reopened pixels, and observes native UI and process outcomes. It uses isolated test profiles and Projects.
- The existing release, upgrade, browser reliability and native contract suites remain release gates.

These checks establish specific functional and durability properties. They do not establish visual quality, scientific truth or universal correctness. Scientific evidence, hypotheses and earlier negative evaluation results remain accessible through the [context index](CONTEXT-MANAGEMENT.md).
