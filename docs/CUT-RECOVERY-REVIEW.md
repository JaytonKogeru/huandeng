# Cut editing and output review

Based on the sequence-output candidate. This is a local review build, not an installed release.

## Author workflow

- With tracks, **Source canvas** edits the underlying slide. **Cut Desk** previews the composed sequence. F5 keeps the existing with-tracks default; the presentation menu can also play the source alone.
- For PNG, PDF, PPTX and MP4, the Export dialog identifies the output content. If tracks appear while a source-only export is preparing, the export stays source-only. The ZIP remains the complete editable project.
- A failed track change stays visible in the Cut Desk. Retry reuses an unconfirmed transaction; a definite revision mismatch is merged only when it can preserve the other writer's work. A change to the same track offers **Save as new track**, **Copy draft**, or explicit discard. Concurrent deletions can be copied or discarded.
- A draft is retained in memory and, when available, in tab session storage scoped to the project. Reloading that tab restores it. Copy the draft before closing the tab or the application if you need a separate permanent record.
- Present, Export and history actions wait for a page autosave. Unresolved writes, recovery and unrelated mutations still block conflicting commands.

## Verification

The focused Vitest suites cover independent track changes, conflicting updates and deletions, repeated acknowledgements, page-save barriers and output-choice races. The native scripts launch a packaged Windows Editor with a separate profile, runtime and fresh disposable project:

```sh
node scripts/verify-cut-polish.mjs <candidate-exe> <checkout> <existing-evidence-folder>
node scripts/verify-sequence-output.mjs <candidate-exe>
```

The first test uses real pointer input, simultaneous writer revisions, an interrupted acknowledgement, and reload recovery. The second opens or parses actual PNG, PPTX, PDF, MP4 and project ZIP outputs. Neither uses an existing presentation.

The THUG review build reuses the verified ea478e1 portable runtime and its unchanged, pinned Paint assets. Its production React/CSS bundle, companion files and appearance assets are built from this worktree. The content manifest is regenerated for this source revision. For a full online release build, use the normal packaging script rather than the review launcher.
