# Delivery: Git, pull requests, CI and deployment (0.3.0)

Status: **Implemented** for Git delivery, pull request creation and CI inspection;
**Implemented (one provider)** for non-production deployment; production
deployment is **Denied** by policy and has no execution path.

This page describes what AX does, what it checks, and where its authority ends.

## The lifecycle

```text
/ax-task      plan → develop → verify → review → hand off   (delivers nothing)
    ↓  a person decides the change is ready
/ax-git       ax git        new branch, exact files, commit, push the branch
    ↓
/ax-pr        ax pr         pull request, approved per plan; ax ci reads checks
    ↓  a person merges on GitHub (AX has no merge operation)
/ax-deploy    ax deploy     declared preview/staging target, exact commit
```

Every command previews by default and changes nothing. `--execute` needs the
`Plan:` identifier the preview printed. The executor rebuilds the plan from the
repository as it is at that moment and refuses unless the identifier is the same.
Anything that changed after the preview is therefore refused rather than carried
out: HEAD, the branch, a selected file's bytes, the staged set, the remote ref, the
base branch, the title, or the target.

## Architecture

```text
Claude skill (/ax-git, /ax-pr, /ax-deploy)
  ↓ runs
AX CLI (packages/cli: ax git | ax pr | ax ci | ax deploy)
  ↓ composes, passing adapters as arguments
AX core (harness/core)
  ├─ delivery/validate.ts   branch, remote, path, message, target, digest
  ├─ git/argv.ts            the closed set of git operations → argument vectors
  ├─ git/client.ts          the one way git is started
  ├─ git/state.ts           read-only repository state; default branch from evidence
  ├─ git/delivery.ts        planGitDelivery / executeGitDelivery
  ├─ delivery/pull-request  planPullRequest / executePullRequest
  ├─ delivery/ci.ts         normalise and aggregate checks
  ├─ delivery/deploy.ts     planDeployment / executeDeployment, DeploymentAdapter
  ├─ delivery/evidence.ts   quality run recorded for this exact commit
  ├─ delivery/record.ts     schema-validated delivery records
  └─ permissions/authorize  every action decided here, approvals bound to a digest
  ↓
adapters (harness/adapters/github)
  ├─ host.ts                CodeHost over `gh api`: metadata, PRs, checks
  └─ actions.ts             DeploymentAdapter: GitHub Actions workflow dispatch
  ↓
execution/program.ts        argv-only process runner (git, gh); never a shell
```

The three domains stay separate. Local Git is generic (`core/git`). The code host
is an interface in core (`CodeHost`) that the GitHub adapter implements. A
deployment provider is another interface (`DeploymentAdapter`). Core imports
neither adapter. A test asserts that, and another asserts that only
`core/git/client.ts` starts git and only `adapters/github/` starts gh.

## Git: `ax git`

```sh
ax git --branch feat/property-image-upload \
       --message "feat(property): add S3 image upload" \
       --file src/main/java/.../PropertyService.java \
       --file src/test/java/.../PropertyServiceTest.java
# prints the plan and "Plan: 3f9c…"; nothing executed
ax git --execute --plan 3f9c… --branch … --message … --file …
```

**Planned and checked before anything runs:**

- The project root is the repository top level. A merge, rebase, cherry-pick,
  revert or bisect is not in progress, there are no conflicts, and HEAD has a commit.
- The default branch comes from evidence: the remote's recorded HEAD, then
  `delivery.git.default_branch`, then `--default-branch`. Unknown is blocked. So
  are sources that disagree. AX never assumes `main`.
- The branch name is valid, starts with `feat/`, `fix/`, `chore/`, `docs/`,
  `refactor/`, `test/`, `perf/`, `build/`, `ci/`, `style/`, `hotfix/` or `ax/`, is
  not the default branch, and is not a reserved name (`main`, `master`, `trunk`,
  `develop`, `dev`, `development`, `staging`, `production`, `prod`, `release`).
  It must be new, or the one already checked out.
- Every `--file` is relative, has no `..` in it, is not in `.git`, does not start
  with `:` or `-`, and is not a secret path. That rules out `.env` and every
  `.env.*`, keys, certificates, keystores, `id_*` keys, credentials files,
  `secrets/`, `.ssh/`, `.aws/`, `.npmrc`, `.netrc`, `.vercel/`, and service-account
  JSON. The path must resolve inside the repository once symlinks are followed. It
  must be a regular file or a symlink pointing inside, or a deletion git reports. It
  must be at most 20 MiB and contain no PEM private-key block. It must also have a
  change git reports.
- Nothing is already staged except selected files. A commit would carry anything else.
- For a push: the remote exists and is not a mirror.
- `create_branch`, `commit_worktree` and `push_working_branch` are each decided by
  `authorize`. `direct_main_push` and `force_push` are evaluated on every plan and
  shown as denied.

**Execution, in order:** rebuild the plan and compare its digest → `git switch
--create <branch>` if needed, then confirm it is checked out → confirm HEAD has not
moved → `git add -- <exact paths>` with `--literal-pathspecs` → confirm the staged
set is exactly the selection → `git commit --file=-` (the message is sent on stdin
and is never an argument) → confirm a new commit exists and contains exactly the
selection. A hook that altered it stops here, before the push. → `git push
--no-follow-tags --recurse-submodules=no --set-upstream <remote>
refs/heads/<b>:refs/heads/<b>` → confirm the remote branch is at the commit.

Nothing is rolled back. Every rollback git offers rewrites something, so AX reports
exactly which step it stopped at.

The allowlist (`core/git/argv.ts`) has no force, lease-force, delete, reset,
rebase, checkout-of-a-path, or amend. A caller cannot reach one, because the only
input is an operation name from a closed union. Branch names, remotes, paths and
SHAs are validated again at that point, and the builder throws rather than build a
vector around a value it rejects.

## Pull requests: `ax pr`

```sh
ax pr --title "feat: add property S3 image upload" --body "…"
ax pr --execute --plan <id> --approved-by "<your name>" --title … --body …
```

The plan checks the following:

- The remote is a github.com repository, and its metadata is readable.
- Head and base are valid, and the base comes from GitHub, the remote HEAD, or the
  declaration. Disagreement is blocked; `--base` states it outright.
- The head is not the default branch or a reserved name, and head differs from base.
- The branch exists, the commit is reachable from it, and the remote branch is at
  that commit.
- No pull request is already open for the head.
- The last quality run recorded for this exact commit did not fail. A missing run
  is a warning, because CI still runs.

`create_pull_request` requires approval. The approval carries the plan digest,
which covers repository, head, base, commit, title and body. It is valid only for
that digest, recomputed at execution time. An approval for one branch, commit,
base, title or repository therefore does not cover another. Nothing about an
approval is stored. After creation AX reports the number, URL, head, base and
commit. **AX has no merge operation.**

## CI: `ax ci`

```sh
ax ci                 # HEAD
ax ci --branch feat/x
ax ci --commit <40-char sha>
```

AX reads check runs and commit statuses for one exact commit. The states are
`passed`, `failed`, `pending`, `cancelled`, `unavailable` and `unknown`. Queued and
in-progress runs are `pending`. No checks at all is `unavailable`. Skipped and
neutral checks are listed but carry no weight, and if they are the only checks the
result is `unavailable`. A partial page of results is treated as unreadable. An
unrecognised conclusion is `unknown`. **The exit code is 0 only for `passed`.**

## Deployment: `ax deploy`

Targets are declared, without credentials, in `.ax/project.yaml`:

```yaml
delivery:
  deployment:
    targets:
      - id: web-preview
        environment: preview        # preview | development | staging | production
        provider: github-actions
        workflow: deploy-preview.yml
      - id: production
        environment: production
        provider: vercel
```

| Environment | Capability | Decision |
| --- | --- | --- |
| preview, development | `preview_deploy` | allowed |
| staging | `staging_deploy` | requires approval bound to target and commit |
| production | `production_deploy` | **denied**; no flag, approval or target shape changes it |

A plan is blocked unless all of the following hold:

- The tree is clean. AX's own `.ax/runs/` records don't count as edits.
- HEAD is on a branch, and matches `--commit` if one is given.
- A quality run over a clean tree at exactly this commit is recorded as passed.
- The provider's configuration exists.
- The remote branch is at the commit.
- CI is not failed, cancelled, pending or unknown. Staging additionally requires
  `passed`; for preview, `unavailable` is a visible warning.

An unknown target, an unknown environment, and a provider with no adapter are
denied. A production target is denied before any adapter is consulted.

**The only provider with an adapter is `github-actions`.** It dispatches the
declared workflow with `gh workflow run <file> --ref <branch>`, immediately after
core re-checks that the remote branch is at the planned commit. A successful
dispatch is reported as **`DISPATCHED`**, which is not a finished deployment. Read
the workflow's own result with `ax ci`. Vercel, Railway, Fly and the rest are
declarable, and are denied with "no AX adapter".

## Authentication

AX stores no token anywhere. GitHub access belongs to the GitHub CLI (`gh auth
login`). AX asks `gh auth status` for its exit code only, discards the output (which
names the account), and reports `available` or `unavailable`. A remote URL with
embedded credentials is reduced to host and `owner/name` before anything else sees
it. Delivery records have no field that could hold a token, URL, environment value
or absolute path, and the schema rejects unknown fields.

## Records

Every `--execute` and every `ax ci` writes a record under `.ax/runs/delivery/`. That
directory is ignored by the `.ax/.gitignore` an adoption creates. A record holds the
operation, timestamps, actor, plan digest, approval (capability, person and
instant), remote name, slug, branch, base, SHAs, selected paths, per-step
status, PR number and URL, CI state, target and environment, and short notes.
Quality runs now also record the commit they ran against and whether the tree was
clean. Delivery reads that commit to decide whether a commit was verified.

## Trust boundary: what this does not do

- **AX is a boundary only for work that goes through AX.** `git push` typed into a
  shell, or `gh pr merge` run by anyone, is unaffected by any of this.
- The generated Claude settings deny Claude direct `git push`, `git commit`,
  `git rebase`, `git branch -D`, `gh pr create`, `gh pr merge` and `gh workflow run`.
  They apply to new adoptions only (`ax migrate` does not rewrite `settings.json`),
  and they are client settings, not operating-system isolation.
- `--approved-by` is a statement typed at a CLI. AX binds it to one exact plan and
  records it, but it cannot prove a human typed it. An assistant with shell access
  could copy the identifier. The skills tell the assistant never to fill it in
  before the person approves; that is an instruction, not a mechanism.
- The CLI's actor is always `human-cli`. It cannot tell whether a person or an
  assistant started it.
- Git hooks run as usual, and so do signing and credential helpers. AX never skips
  them. A hook that changes the commit stops the push; a hook that refuses fails the step.
- Between the final remote-ref check and the workflow dispatch there is a window
  in which someone else could push to the branch. The dispatch names the branch,
  not the SHA, because `workflow_dispatch` accepts only refs.
- `ax git` works only when the project root is the repository top level.
