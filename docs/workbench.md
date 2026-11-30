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
secret for a cookie and redirects to Home. Every restart has a new
secret, so an old link or cookie stops working. `AX_WORKBENCH_PORT` changes the
port. `npm run dev --workspace @ax-harness/workbench` starts a development server
through the same launcher.

## Screens

A persistent sidebar (collapsible to an icon rail from 1024 px, a sheet below that)
holds the navigation. Only implemented screens are links. AI Sessions, Prompt Library,
Workflows, Changes, Verification, Connections, Knowledge and Settings are listed as
*Planned*: plain text that cannot be focused or followed.

| Route | What it is for |
| --- | --- |
| `/` Home | The most recently changed open task with its next step, the other open tasks, and the registered projects |
| `/tasks` | Every task across projects, filtered by status and project with plain links (bookmarkable, no script needed) |
| `/projects` | The registry. Registering sits behind a button, open by default only while there are no projects |
| `/projects/[id]` | A project's tasks, a new-task form behind a button, and stack evidence from the inventory |
| `/tasks/[id]` | The task workspace: lifecycle position, the next permitted move as one button, the requirement and checks as text, and **Edit task** for the form. A context panel (project, stack, exact lifecycle state, record) sits on the right from 1280 px and can be hidden; below that it follows the page |

The lifecycle's twelve states are shown as seven working phases (Define, Investigate,
Plan, Implement, Verify, Review, Deliver) with the exact state written underneath. The
record still stores the exact state and only `canTransition` decides moves; the grouping
in `lib/phase-groups.ts` is presentation, and a unit test checks that it covers every
state once, in order. Phase history and approval records do not exist yet, and the
context panel says so rather than inventing them.

Theme (system, light, dark), the sidebar's collapsed state and the context panel's
visibility are per-browser preferences in `localStorage`, applied before first paint.
They are conveniences, not records, and everything works when storage is blocked.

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
- `apps/workbench/e2e/` — 44 Playwright tests against a production build on port
  4318 with a scratch data home, so a run never touches real records or an open
  workbench. `AX_WORKBENCH_E2E_PORT` moves both the port and the scratch directory, so
  two checkouts can run them at once. They cover the locked and unlocked states, the
  cookie's attributes, cross-origin writes, every refusal message when adding a
  project, a task from creation through edits, phase moves and reloads, the failure
  path offered as a return, a refused phase skip, a failed save and a failed move each
  keeping the page as it was, not-found pages, a damaged record reported on every
  list, the sidebar (planned items not links, collapse persisting), the theme, the
  context panel, the skip link, keyboard-only use with visible focus, no sideways
  scrolling and usable target sizes at 1920, 1440, 1280, 1024, 768 and 390 pixels with
  long and Korean text, the navigation sheet below 1024 px, and axe WCAG 2.2 A/AA
  checks in light and dark at every width, including the open editor, a form error and
  the sheet. `npm run e2e` runs them after the console's.

  They found three defects that unit tests could not: the saved confirmation was
  discarded by a remount, the lifecycle strip scrolled without being keyboard-reachable,
  and a long repository path widened the page on tablets and phones. The redesign's
  run found three more: a root loading boundary turned not-found pages into HTTP 200,
  grid containers without an explicit column let long names widen phone layouts, and
  one test depended on another having created the data home.

## Known limitations

- Windows only has been exercised. macOS and Linux are untested.
- Browser tests run in Chromium only.
- A browser cannot supply a folder's absolute path, so the path is typed.
- `next build` warns that core's inventory and git readers cause whole-project file
  tracing. That only affects deployment bundles, and the workbench is never deployed.
- One server process is assumed. Writes are serialised within it; two workbench
  processes on the same data home could overwrite each other's edits.
- There is no loading screen: a loading boundary would start the response before a
  missing record can return 404. Local reads are fast enough that none is needed yet.
