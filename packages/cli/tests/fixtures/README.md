# CLI fixtures

Minimal repositories that stand in for the stacks AX claims to detect. They exist so
the end-to-end tests exercise real manifests rather than strings assembled in a test
body.

Each is copied into a temporary directory before a test touches it, so nothing here
is ever written to. They are not published: `packages/cli/package.json` ships `dist`
only.

They are deliberately not buildable. A fixture proves what detection reads, and
detection reads manifests without interpreting them — no test in this repository
runs Maven, Gradle, or a Next.js build.
