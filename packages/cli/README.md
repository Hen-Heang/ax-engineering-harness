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
