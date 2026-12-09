# My Merge Radar

A pane beside the Claude Code chat that shows a Git repository's branches the way GitHub does, the Claude conversations working on each one, and which branches are safe to merge into `main`.

It is for people who run several work fronts at once, each on its own branch or worktree, often with a Claude conversation per front, and then have to bring them back into `main` one by one.

![icon](.claude-plugin/icon.png)

## Install

In Claude Code (2.1.275 or later):

```
/plugin install my-merge-radar --marketplace rogeraleite/my-merge-radar
```

Or from a shell:

```sh
claude plugin install my-merge-radar --marketplace rogeraleite/my-merge-radar --scope user
```

Then run `/reload-plugins` (or start a new session) and open the pane with `/my-merge-radar`.

Requirements: Git and Python 3 on the `PATH`. The FlutterFlow CLI is optional (see below).

## What the pane shows

- A commit graph of `main` and the open branches, with fork and merge lines.
- For each open branch:
  - commits ahead of and behind `main`, and the list of commits;
  - its worktree, if it has one, and any uncommitted files there;
  - the Claude conversations open on that branch or its worktree, busy or idle;
  - the sprint status read from a `status.md`, when the project uses that convention (see below);
  - a verdict: **Safe to merge** or **Do not merge yet**, with the blockers.
- Branches already merged into `main`, collapsed at the end.
- FlutterFlow branches (active and open), when the repository has `.flutterflow/config.yaml` and the `flutterflow` CLI is installed. The list is cached for 5 minutes.

The pane refreshes every minute, and has a **Refresh now** button.

The base branch is `main`, or `master` if there is no `main`, or whatever `origin/HEAD` points to.

## When a branch is "safe to merge"

A branch is green only when none of these is true:

1. A simulated merge (`git merge-tree`) predicts a conflict with `main`.
2. Another Claude conversation is open on the branch or its worktree.
3. The worktree has uncommitted files, or the branch has no commits yet.
4. The project uses sprint `status.md` files, and the branch's one does not say the stage is done and reviewed (or the branch has none).

## Buttons

- **Commits**: the commits the branch has and `main` does not.
- **View diff**: the branch's diff against `main` (up to about 90 KB).
- **Ask Claude to merge**: writes a merge request, with the current blockers, into your message box. Nothing is sent until you press Enter.
- **Message the conversation**: sends a message to the Claude conversations working on that branch.

## Language

The pane speaks English and Portuguese. The `language` option is `auto` by default: it follows Claude Code's `language` setting, then the system locale (`LC_ALL`, `LC_MESSAGES`, `LANG`). Set it to `en` or `pt` to choose one, from the plugin's options in `/plugin`.

## Optional conventions

Nothing below is required. The pane works on any Git repository; these only add detail when a project has them.

### Sprint `status.md`

If a branch has a `status.md` (in any folder) with lines like these, the pane reads the stage and review state from it:

```markdown
- **Git branch:** `work/my-feature`
- **Stage:** done, reviewed by A3
- **Deploy condition:** behind a feature flag

| Role | State |
| --- | --- |
| A3_Reviewer | approved |
| A4_Finalizer | pending |
```

The Portuguese names work too: `Branch Git`, `Etapa` / `Etapa atual`, `Condição de deploy`, and an `Estado` column. A stage counts as done when it starts with "done", "complete" or "concluída". Review counts as done when the `A3_Reviewer` row says approved or done; without that row, when the stage is done and mentions a review (or A3 / A4).

The sprint check runs only when `main` itself has a `status.md` in this format. In that case, a branch without one is blocked.

### Session harness

Projects that create one worktree per work front with a script can record each one as a JSON file in `<state dir>/sessions/`:

```json
{ "slug": "my-feature", "git_branch": "work/my-feature", "ff_branch": "my-feature",
  "scope": ["docs/sprints/my-feature/"], "worktree": "/path/to/worktree" }
```

The state dir comes from an environment variable whose name ends in `_HARNESS_STATE_DIR`, or from a `*_STATE_DIR:-<path>}` default in `scripts/_session_lib.sh`. When a branch has a harness entry, the pane shows its scope, and the merge request asks Claude to finish it with the project's `session-finish` script.

## What it changes

The collector (`scripts/collect.py`) only reads. The one side effect is `git merge-tree`, which writes loose objects into the Git object store without touching any branch, index or file. The FlutterFlow CLI runs in a temporary folder, never inside your repository.

## Em português

Painel ao lado do chat do Claude Code que mostra as branches de um repositório Git como o GitHub, as conversas do Claude trabalhando em cada uma e o que é seguro mergear na `main`. Instale com `/plugin install my-merge-radar --marketplace rogeraleite/my-merge-radar` e abra com `/my-merge-radar`. O painel segue o idioma do Claude Code; para fixar em português, ponha a opção `language` em `pt`.

## License

[MIT](LICENSE)
