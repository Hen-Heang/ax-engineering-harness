# @ax-harness/cli

The `ax` command: the command-line interface to the
[AX Engineering Harness](https://github.com/Hen-Heang/ax-engineering-harness).

```sh
cd my-project
ax init            # propose an adoption; writes nothing
ax init --write    # create the files it listed
ax doctor          # what is declared, what exists, what could run
ax validate        # resolve the declaration and its context references
ax quality         # the declared quality pipeline
```

`ax quality --execute` is the only command that runs a project's own commands.
Everything else reads.

`ax claude-skill --write` installs the global `/ax-init` skill into your Claude Code
configuration, so you can adopt the harness from inside any repository.

Adoption generates Claude Code commands under the `ax-` prefix — `/ax-task`,
`/ax-plan`, `/ax-dev`, `/ax-debug`, `/ax-review`, `/ax-ui-review`, `/ax-verify` — so
an AX command is distinguishable from the client's own. A project adopted before
0.2.0 carries the earlier generic names:

```sh
ax migrate         # what would be renamed; writes and removes nothing
ax migrate --write # apply it
```

A skill moves only when its contents hash to a version AX generated. One you edited
is preserved and reported instead.

Run `ax --help` for the full list, or see the repository README for installation,
profiles, policies, and what each command reports.

## Not yet published

This package is `private` while the harness is experimental. Install it from source
with `install.ps1` or `install.sh` in the repository, or link a checkout:

```sh
npm link --workspace @ax-harness/cli
```

## Licence

MIT — see [LICENSE](LICENSE).
