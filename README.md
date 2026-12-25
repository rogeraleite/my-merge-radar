# My Radar

A pane beside the Claude Code chat that shows a Git repository's branches the way GitHub does, the Claude conversations working on each one, and which branches are safe to merge into `main`.

It is for people who run several work fronts at once, each on its own branch or worktree, often with a Claude conversation per front, and then have to bring them back into `main` one by one.

It also draws the **mission band** above the prompt of every chat (until 0.13 a mod of its own, [mission-band](https://github.com/rogeraleite/mission-band), now archived): see [Mission band](#mission-band).

![icon](.claude-plugin/icon.png)

## Install

It is also listed in [roger-mods](https://github.com/rogeraleite/roger-mods): `claude plugin marketplace add rogeraleite/roger-mods`, then `claude plugin install my-radar@roger-mods`.

In Claude Code (2.1.275 or later):

```
/plugin install my-radar --marketplace rogeraleite/my-radar
```

Or from a shell:

```sh
claude plugin install my-radar --marketplace rogeraleite/my-radar --scope user
```

Then run `/reload-plugins` (or start a new session) and open the pane with `/my-radar`.

Requirements: Git and Python 3 on the `PATH`. The FlutterFlow CLI is optional (see below).

## What the pane shows

- At the top, every Claude chat open on the machine, any project, each with a small moving mark: a spinning arc while it works, a pulsing `!` while it waits for your permission, a pulsing `?` while it waits for your answer to a question, a still dot once it finished and waits for your next message, with how long it has been so, the longest running first. Pressing one opens a card with its project, its state, what it is doing now, its current story and its running subagents. What a chat is doing is recorded by this mod's mission band in that chat (or by mission-band 0.10.0 or later); a chat that has not loaded it yet shows only the state.
- A commit graph of `main` and the open branches, with fork and merge lines. Each commit reads first in plain language (see [Commit titles](#commit-titles)), with its technical title under it, and the graph marks the Claude conversations open in the repository:
  - a legend lists them, each with a color, its identification emoji, its feature when it has a mission card, and the branch it is on;
  - a ring in the conversation's color around a commit's dot, and its emoji beside the commit, mark a commit that conversation made;
  - a filled tag in its color (`◀ 🧾 name`) marks the commit where it is now: the tip of its branch.
  - each commit is a row you can press: it opens a card under it saying what happened (a commit on which branch, or a merge that brings one branch into another), the technical title, what runs it, and which open chat each emoji stands for, with the full names of the branches and chats the row's tags cut, and a button to copy the hash.
- Every open conversation is named by an emoji no other open conversation has, then its title (`🦊 Fixing the login`), everywhere in the pane. The mission band picks the emoji and puts it in the conversation's real title; the pane applies the same rule (the first to take an emoji keeps it, a conversation asking for a taken one gets a free one), so conversations without a mission are told apart too.
- Where the project is published, when the repository records it (see [Publications](#publications)): a line for each environment with how many commits of `main` it does not have yet, a `🚀 Pilot` tag on the commit it runs, and an orange bar beside the commits it lacks. Branches already merged say whether they are in it.
- For each open branch, first what it is about:
  - the sprint's title and goal, when the project keeps a sprint `status.md` (the goal comes from its `## Goal` / `## Objective` / `## Objetivo` section, or the `plan.md` next to it), and the branch description set with `git branch --edit-description`;
  - the Claude conversations that worked on the branch, open or closed, with their titles, when they were last on it, and the first thing asked there. They come from the transcripts Claude Code keeps in `~/.claude/projects`, read locally;
  - the folders the branch changes, the busiest first;
  - a **Summarize with Claude** button that writes a short summary of what the work is for, what looks done and what looks left.
- Then where it stands:
  - commits ahead of and behind `main`, and the list of commits;
  - its worktree, if it has one, and any uncommitted files there;
  - the Claude conversations open on that branch or its worktree, busy or idle;
  - the sprint status read from a `status.md`, when the project uses that convention (see below);
  - a verdict: **Safe to merge** or **Do not merge yet**, with the blockers.
- A cleanup verdict on every branch, with the reasons:
  - **Can go: already merged** — its tip is in `main`;
  - **Can go: its changes are already in** — every commit is in `main` by patch (cherry-picked or squashed);
  - **Stalled** — no commit for 21 days (14 for a branch that exists only on the remote), no open conversation, nothing uncommitted;
  - **Alive** — anything else.
- Branches already merged into `main`, collapsed at the end.
- A **version pulse** box at the top (see below).
- FlutterFlow branches (active and open), when the repository has `.flutterflow/config.yaml` and the `flutterflow` CLI is installed. The list is cached for 5 minutes.

The pane refreshes every minute, and has a **Refresh now** button.

The base branch is `main`, or `master` if there is no `main`, or whatever `origin/HEAD` points to.

## When a branch is "safe to merge"

A branch is green only when none of these is true:

1. A simulated merge (`git merge-tree`) predicts a conflict with `main`.
2. Another Claude conversation is open on the branch or its worktree.
3. The worktree has uncommitted files, or the branch has no commits yet.
4. The project uses sprint `status.md` files, and the branch's one does not say the stage is done and reviewed (or the branch has none).

## Version pulse

The radar is for working in pulses: open several branches, close them into `main`, and every 5 closed branches (epics) write down what the product gained.

An **epic** is a branch the pane saw open (with commits of its own) that then closed into `main`: merged, or squashed (all its changes are in `main`). A branch deleted without its changes in `main` is not an epic. The pane keeps the branches it saw open in Claude Code's plugin store, per repository, so it only knows about the branches it saw while it was open; merge commits on `main` count too, for branches merged while it was closed.

The box shows the pulse number, the epics closed since the last pulse (or since the last tag, before the first pulse), and a button:

- **Generate version-pulse N**, once 5 epics have closed;
- **Generate version-pulse N early (k/5)** before that.

Pressing it gathers the facts (each epic's sprint goal, commits and changed files, sorted into screens, routes, docs, tests by type and migrations) into a file in the system's temporary folder, and writes a request into your message box. Nothing is sent until you press Enter. The request asks Claude to write, in the repository:

- `version-pulse/pulse-NNN.html`: a self-contained page with the pulse summary, each epic, screens and docs that changed, and the use cases now supported with whether tests cover them and which kinds;
- `version-pulse/manual.html`: the user manual, extended at every pulse;
- `version-pulse/index.html`: the list of pulses.

Each pulse page carries `<meta name="version-pulse" content="n=…;base=<sha>;at=…">`. The pane reads it to number the next pulse and to start the next window at that commit. The pulse number is the pulse's own: the pane never changes the project's `VERSION`, `CHANGELOG` or tags.

## Publications

The graph marks the commit that each environment (pilot, production, staging) runs. The pane reads it from the repository, with nothing to configure, from the first of these it finds for each environment:

1. a tag or branch named after it: `pilot`, `production`, `prod`, `staging`, also with a prefix (`deploy/production`, `origin/prod`) or in Portuguese (`piloto`, `produção`, `homologação`);
2. the newest commit of `main` whose title names the environment, says it was published or deployed (`publicado`, `publicação` and `no ar` work too; `sem publicação` does not count) and gives the published commit's hash, alone or at the end of an image name:

```
docs: pilot published with image main-dddbb43
```

A title records one environment: the one named nearest to the word that says it was published, so `Pilot only has the Draft and Production modes · docs: pilot published with image main-dddbb43` marks the pilot, not production.

The newest version tag in `main` (`v1.2.3`) is marked too, as `🏷 v1.2.3`.

This is what the repository records, not a check of the server: a publication or a rollback that nobody recorded does not show. With more than one environment, the orange bar follows the first of pilot, production and staging. "Beyond docs" leaves out the commits that change only `docs/` or Markdown files.

## Commit titles

In a Git repository, the pane asks every Claude conversation (through the system prompt) to start each commit title with a short plain-language sentence, like the title of a story: what was done, where in the product and what for. Then ` · ` and the technical title in the format the project already uses:

```
Cart shows the shipping fee before payment · feat(checkout): S3 — shipping line (PR #42)
```

The graph shows the sentence in bold and the technical title under it. The sentence is written in the language of the project's commits. Turn off the `commitTitles` option in `/plugin` to stop asking.

For commits that have no sentence (older ones, or ones written by hand), the **Plain-language titles** button above the graph asks Claude Haiku for one, up to 40 commits a press. Those show with a ✦, are kept across sessions, and count toward the session's cost.

### Which conversation made a commit

The collector reads it from the transcripts Claude Code keeps in `~/.claude/projects`: a Bash call that ran `git commit`, and the hashes its output showed. A hash counts when it is git's own `[branch abc1234]` line, or when the commit's subject is in the command; a subject found in a commit command also names the commit after a rebase changed its hash. Only open conversations are marked.

## Closing a chat

In a Git repository, the mod also asks every Claude conversation to say when it can be closed. When what you asked for is delivered and checked, its last message ends with a card:

> # ✅ 🦊 YOU CAN CLOSE THIS CHAT
>
> **Fixing the login**: the login accepts the new password on the first try.
>
> | | |
> |---|---|
> | 💾 **Commit** | `abc1234` Login accepts the new password on the first try |
> | ☁️ **Push** | `main` on GitHub, checked |
> | 🧪 **Tests** | 12 of the login, 0 failures |
> | 🚀 **Published** | no |
>
> 🧭 **Next step:** publish, so the users who reported the bug get the fix.
> ⏸️ **Can wait:** the password-strength hint, until the new sign-up screen.
> 🗑️ **Can drop:** the old login test page, nobody uses it.

The last lines are Claude's recommendations for moving the project forward: the one next step, what can wait and what is not worth doing any more, each with a short reason, based on the conversation and the project's backlog or plan.

While something still depends on the chat, the card says **⏳ DO NOT CLOSE THIS CHAT YET**, with what is missing, what it needs from you and the recommended next step. The emoji is the one the mission band gave the chat; without one there is none.

The `chatClosing` option, in `/plugin`, sets how far it goes:

- `card` (default): only the card. It does not authorize a commit, a merge or a push.
- `push`: before the card, Claude commits the conversation's files, merges its branch into `main`, deletes the branch and its worktree, and pushes `main`, without asking. It never forces a push, deploys or tags, and it stops to ask when a push to `main` would deploy, when the remote diverged or on a conflict that is not obvious.
- `off`: nothing.

The project's own instructions win where they say otherwise. This is a request in the system prompt, so Claude follows it; the mod does not run these Git commands itself.

## Buttons

- **Plain-language titles**: see [Commit titles](#commit-titles).
- **Summarize with Claude**: gathers the branch's sprint documents, commits, changed files and conversation prompts, and asks Claude Haiku for a summary of at most 4 sentences. It runs only when you press it, through your Claude Code session's own account, and counts toward the session's cost.
- **Explain commits**: asks Claude Haiku for one sentence per commit (what changed and what for) and one line saying what the whole branch is. The explanations show under each commit and are kept across sessions, marked when the branch has changed since. It runs only when you press it, and counts toward the session's cost.
- **Commits**: the commits the branch has and `main` does not.
- **View diff**: the branch's diff against `main` (up to about 90 KB).
- **Ask Claude to merge**: writes a merge request, with the current blockers, into your message box. Nothing is sent until you press Enter.
- **Message the conversation**: sends a message to the Claude conversations working on that branch.
- **Delete branch** / **Delete on the remote**: shown on branches whose verdict is not "Alive", and only when no other conversation is on the branch and it has no worktree. The first press asks for a confirmation; the second runs `git branch -d` (merged) or `git branch -D` (squashed or stalled), or `git push <remote> --delete <branch>` for a branch that exists only on the remote. The pane lists the branches it deleted with the command that brings each one back.

## Language

The mod speaks English and Portuguese: the pane, the mission band, the relative dates (git writes them only in English; in Portuguese the collector turns "41 minutes ago" into "há 41 minutos"), and what it asks of Claude in the system prompt and in the `mission_update` tool. English is the default.

To switch, set the `language` option in `/plugin` (the plugin's options), or from a shell:

```sh
echo '{"language":"pt"}' | claude plugin configure my-radar@roger-mods --values-stdin
```

- `en`: English (the default);
- `pt`: Portuguese;
- `auto`: Claude Code's `language` setting, then the system locale (`LC_ALL`, `LC_MESSAGES`, `LANG`).

A chat reads the option when it starts: run `/reload-plugins`, or open a new chat, after changing it. The band's title command follows the language: `/title` in English, `/titulo` in Portuguese.

## Opening by itself

The pane opens by itself when a conversation starts inside a Git repository. Outside Git it stays closed, and `/my-radar` opens it anywhere. Turn off the `autoOpen` option in `/plugin` to open it only on request.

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

### Mission cards

When a conversation leaves a card in `~/.claude/mission-band/sessions/<session id>.json` (the mission band writes one), the pane shows it under that conversation: the feature with its ID (`ref`) and source file (`source`) when given, the sprint, how long ago it was updated, and one square per story (□ to do, ◧ in progress, ■ done, ▨ blocked) with the story in progress. A card updated more than 3 working turns ago is marked stale. Only open conversations are read.

```json
{ "sessionId": "…", "feature": "Config cascade", "ref": "V6-006", "source": "docs/plan.md#cascade",
  "sprint": "v6 · S2", "emblem": "🧾",
  "stories": [{ "id": "S1", "title": "City rule", "status": "done" }],
  "updatedAt": "2026-12-09T20:00:00Z", "staleTurns": 0 }
```

## What it changes

Besides the pane, the mod adds two sections to Claude's system prompt in Git repositories: the request for plain-language commit titles (off with `commitTitles`) and the one for the [closing card](#closing-a-chat) (`chatClosing`). It does not rewrite commands or commit messages. With `chatClosing` set to `push`, Claude commits, merges and pushes at the end of a chat without asking.

The collector (`scripts/collect.py`) only reads. Deleting a branch happens only through the two-press button above, and the pulse report is written by Claude, after you send the request. The collector's one side effect is `git merge-tree`, which writes loose objects into the Git object store without touching any branch, index or file. The FlutterFlow CLI runs in a temporary folder, never inside your repository.

To find the conversations of each branch, the collector reads the transcripts of the repository's own folders in `~/.claude/projects` (the main checkout and its worktrees, nothing else) and keeps a small index in the system's temporary folder, so later refreshes read only what was added. The first refresh on a large history can take some seconds.

## Em português

Painel ao lado do chat do Claude Code que mostra as branches de um repositório Git como o GitHub, as conversas do Claude trabalhando em cada uma e o que é seguro mergear na `main`. Ele também pede a toda conversa do Claude que comece o título de cada commit com uma frase em linguagem humana, seguida de ` · ` e do título técnico de sempre; o gráfico mostra a frase em destaque e marca, com cor e emblema, qual chat aberto fez cada commit e onde cada um está agora. Quando o repositório registra a publicação (tag ou branch `piloto`/`production`, ou um commit como `docs: pilot published with image main-abc1234`), o gráfico marca com 🚀 o commit que está no ar e, com uma barra laranja, o que ainda não foi publicado. Quando o que você pediu fica pronto, a conversa termina com um cartão dizendo que pode ser fechada; com a opção `chatClosing` em `push`, ela antes faz commit, merge na `main` e push. Instale com `/plugin install my-radar --marketplace rogeraleite/my-radar` e abra com `/my-radar`. O mod fala inglês por padrão; para usá-lo em português (painel, faixa da missão, datas e o que ele pede ao Claude), ponha a opção `language` em `pt` em `/plugin`, ou `echo '{"language":"pt"}' | claude plugin configure my-radar@roger-mods --values-stdin`, e rode `/reload-plugins`. Em `auto`, segue o idioma do Claude Code e depois o do sistema.

## License

[MIT](LICENSE)

## Mission band

A band above the prompt of every chat with the chat's mission, outlined in the chat's color in the radar (the color of its ◀ tag and rings), so you find the chat at a glance; until the radar has seen the chat (or outside a Git repository), a fixed color taken from the conversation's id.

The band is always on screen, with or without a mission:

- A chat with no mission shows its emoji, its name (without one, the start of your first request), its color and "no steps recorded yet" where the squares go.
- A chat you reopen gets its band back as it was: title, emoji, squares and summary, read from the files below. `/clear` starts a new one.
- In VS Code the extension hides everything above the prompt while a question from Claude is open, so a short band (emoji, title, color, squares) is drawn with the question. While a **permission** request is open, the extension hides the band and gives mods no place to draw: it comes back once you answer.

- First line: the emoji and the chat's title in plain language, whole, then ✏️ and 📡 Radar.
- Second line: done/total, one square per story, then the summary cut with …. In VS Code and on mobile the squares are green when done, pulsing yellow while in progress, empty when to do and red when blocked; the open band lists the story of each (these surfaces have no hover). Elsewhere they are □ to do, ◧ in progress, ■ done, ▨ blocked, and pressing (or hovering) one shows its story; pressing the summary opens the rest: the technical name, the sprint, how long ago it was updated, the source file, the whole summary and what is being done now.
- Claude fills it with the tool `mission_update` (`mcp__my-radar__mission_update`) when a piece of work has several steps, and updates it whenever a story changes.
- The title: Claude suggests one; press ✏️ or type `/title <your title>` (`/titulo` in Portuguese) to set yours, which always wins. Empty, it goes back to the suggested one. The title also becomes the chat's name, led by its emoji, which no other open chat has.
- Every prompt, tool, permission request, question and stop, the chat records what it is doing and since when in `~/.claude/mission-band/activity/<session id>.json`, which the agents strip at the top of the pane shows for every open chat. The mission card goes to `~/.claude/mission-band/sessions/`, the emoji to `~/.claude/mission-band/emoji/`, the title you wrote to `~/.claude/mission-band/titles/` (the folder keeps its old name, so the chats still running mission-band and this mod read each other).

To tie the band to the project's plan, create `.claude/mission-band.json` at the repository root: `{ "sources": ["docs/plan.md", "docs/plans/"] }` (an item ending in `/` stands for the `.md` files in that folder). With sources declared, a mission needs a `ref` (an ID found in a source, or `—`) and may cite `source` (a file among them, with an anchor); the band refuses an ID or a file outside them.
