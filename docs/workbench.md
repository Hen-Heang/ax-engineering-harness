# AX Workbench (Experimental)

A local task workspace for one person. You register local repositories, create a
task for one of them, and the task keeps its title, description, lifecycle phase,
status and acceptance checks between sessions and between tools.

This is **Phase 1** of the Workbench roadmap: local records and nothing else. It
does not run an AI client, execute a command, read source files, or write to Git.
Those arrive in later phases, each separately approved.

```sh
npm run workbench          # builds core and the workbench, then starts it
```

The launcher prints a link of the form
`http://127.0.0.1:4317/unlock?token=…`. Open it; that exchanges the per-run
secret for a cookie and redirects to the projects page. Every restart has a new
secret, so an old link or cookie stops working. `AX_WORKBENCH_PORT` changes the
port. `npm run dev --workspace @ax-harness/workbench` starts a development server
through the same launcher.

## How it differs from the console

| | `apps/web` console | `apps/workbench` |
| --- | --- | --- |
| Purpose | Public showcase of the harness definitions | Personal, local task records |
| Reads the filesystem | Never (tests enforce it) | Its data home, and registered project roots through the bounded inventory |
| Writes | Nothing | Its own JSON records only |
| Hosting | Deployable | Never deployed; no deployment configuration, tests enforce it |
| Network | Any | `127.0.0.1` only |

They share styles and UI primitives by copy, not by import, and the console does not
import the workbench (a test checks it).

## Where records live

Outside every repository, so task text is never one `git add .` away from a commit:

| Platform | Default |
| --- | --- |
| Windows | `%LOCALAPPDATA%\ax-workbench` |
| macOS | `~/Library/Application Support/ax-workbench` |
| Linux | `$XDG_DATA_HOME/ax-workbench`, else `~/.local/share/ax-workbench` |

`AX_WORKBENCH_HOME` (absolute) overrides it. Keep separate homes for personal and
work records rather than mixing them.

```text
projects.json          { schemaVersion: 1, projects: WorkbenchProject[] }
tasks/<task-id>.json   TaskRecord
```

Writes go to a temporary sibling and are renamed into place. A record that no longer
validates is listed as unreadable on the page and left on disk untouched.

## Contracts

Both are core schemas with generated types, validated on every read and write:

- [`task.schema.json`](../harness/schemas/task.schema.json) — the phase is a state of
  the existing [lifecycle](workflow.md), and `applyTaskUpdate` refuses any phase move
  the lifecycle does not permit (`canTransition`, including failure paths). Checks
  start `unrun`. Their states are what a person records, **not evidence that a check
  ran**; the page says so.
- [`workbench-project.schema.json`](../harness/schemas/workbench-project.schema.json)
  — a name and the canonical root.

The pure logic is in `harness/core/tasks/task.ts`; storage and HTTP are in the app.

## Security boundaries

- **Loopback only.** The launcher passes `--hostname 127.0.0.1`.
- **Per-run secret.** Without `AX_WORKBENCH_TOKEN` (32+ characters, set by the
  launcher) every page and API returns 503: started any other way, it fails closed.
- **Host check** against DNS rebinding: only `127.0.0.1`, `localhost` and `[::1]`.
- **Origin check**: a request with a foreign `Origin` is refused, and a write without
  any `Origin` is refused.
- **Cookie**: `HttpOnly`, `SameSite=Strict`. Responses are `no-store`, framing denied.
- **Defence in depth**: `proxy.ts` gates every route, and every route handler and page
  that reads records checks again; a test asserts each one does.
- **Project roots**: absolute, existing, local directories only. Network shares,
  device paths, filesystem roots and the data home are refused. The stored root is the
  real path with links and junctions resolved. Registering reads nothing inside it.
- **Identifiers** become file names only after matching `^[a-z][a-z0-9_-]{0,63}$`.
- **Edits** take only `title`, `description`, `status`, `phase` and
  `acceptanceChecks` from a request; a task's identity, project and creation time
  cannot be changed through the API.

These protect against other web pages and other machines. They do not protect against
software already running as you, which can read the data home directly.

## Verification

- `harness/tests/tasks.test.ts` — task contract and lifecycle transitions.
- `apps/workbench/tests/` — root validation (including junction resolution), store
  round trip across instances, unreadable records, path-like identifiers, the access
  decision, every route handler's HTTP contract, and architecture boundaries.
- `apps/workbench/e2e/` — 24 Playwright tests against a production build on port
  4318 with a scratch data home, so a run never touches real records or an open
  workbench. They cover the locked and unlocked states, the cookie's attributes,
  cross-origin writes, every refusal message when adding a project, a task from
  creation through edits and reloads, a refused phase skip, a failed save keeping its
  input, not-found pages, a damaged record being reported, keyboard-only use with
  visible focus, no sideways scrolling at 1440, 1024, 768 and 375 pixels, and axe
  WCAG 2.1 A/AA checks in light and dark at every width. `npm run e2e` runs them after
  the console's.

  They found three defects that unit tests could not: the saved confirmation was
  discarded by a remount, the lifecycle strip scrolled without being keyboard-reachable,
  and a long repository path widened the page on tablets and phones.

## Known limitations

- Windows only has been exercised. macOS and Linux are untested.
- Browser tests run in Chromium only.
- A browser cannot supply a folder's absolute path, so the path is typed.
- `next build` warns that core's inventory and git readers cause whole-project file
  tracing. That only affects deployment bundles, and the workbench is never deployed.
- One server process is assumed. Writes are serialised within it; two workbench
  processes on the same data home could overwrite each other's edits.
