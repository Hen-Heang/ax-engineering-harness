# Showcase (Experimental)

`apps/showcase` (`@ax-harness/showcase`) is the public face of the project: a landing
page for Axweft and the read-only engineering reference, published as plain files.
Axweft itself is never hosted; this site describes it.

## What it is

- A Next.js app built with `output: 'export'`, so `next build` writes static HTML,
  scripts and styles to `apps/showcase/out/` and nothing runs on a server.
- `/` — what Axweft is, how it behaves, and how to run it locally.
- `/reference/…` — the fifteen views of the engineering reference from
  `@ax-harness/reference`, mounted at `/reference` instead of Axweft's `/engineering`,
  with every configuration entry prerendered.

## What it cannot do

A static export has no server, so there are no API routes, server actions, cookies,
middleware or request-time data. Tests in `apps/showcase/tests/static.test.ts` keep it
that way and fail if any of these appears:

- a route handler, `app/api`, middleware, a proxy or a `'use server'` action;
- any read of the environment, `node:` modules, `next/headers` or `next/server`;
- an import of Axweft or its server code, or a dependency on `@ax-harness/workbench`;
- a reference view without a page, or a page that does not render its view.

The browser tests (`apps/showcase/e2e`) serve the exported files as a static host would
and check, at 1440, 768 and 390 px and in light and dark: every page loads with one
main landmark and one heading, nothing scrolls sideways, no link points at
`/engineering`, no request leaves the site, unknown addresses are 404, the section
navigation works, and axe finds no WCAG 2.2 A/AA violation.

## Build and publish

```sh
npm run showcase                       # build core, then export apps/showcase/out/
npm run e2e --workspace @ax-harness/showcase
```

Publishing uploads the contents of `apps/showcase/out/` as a static deployment. Nothing
builds this repository remotely, so no hosting provider can be pointed at Axweft by
mistake, and the site changes only when someone publishes it deliberately. The
repository contains no deployment configuration; Axweft's boundary test fails if
`vercel.json`, `.vercel` or `.vercelignore` appears at the root or a workspace declares a
`vercel-build` script.

Status: built and tested, **not yet deployed**. The intended address is
`ax-engineering-harness.henheang.site`.
