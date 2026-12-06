# OpenSlide framework website

This source-only Next.js app contains the inherited OpenSlide landing page,
framework documentation, search, and framework changelog. The GitHub, npm,
and live-demo links intentionally refer to upstream OpenSlide.

For the HUANDENG desktop Editor, use the [product quick start](../../README.md#get-started),
[editable PPTD examples](../../examples/huandeng-introduction/README.md), and
[agent integration guide](../../plugins/huandeng/README.md).

## Run locally

From the repository root, with Node.js 22.12+ and Corepack:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter web dev
```

Open http://localhost:3000. For a production check, run
`corepack pnpm --filter web build` and then `corepack pnpm --filter web start`.
The [React slide demo](../demo/README.md) runs separately.

## Routes and source

- `/` and `/changelog`: pages in `app/(home)/`.
- `/docs`: framework guides in `content/docs/`, loaded by `lib/source.ts`.
- `/api/search`: documentation search.
- `/llms.txt` and `/llms-full.txt`: documentation for text-based readers.
