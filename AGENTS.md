# Working on Fieldpost

Fieldpost is a sky atlas for the Nancy Grace Roman Space Telescope. A React and three.js viewer lives in `src/`, a Cloudflare Worker in `worker/`, and the rules the two share in `shared/`. [README.md](README.md) explains how it works and where things are. Read the part that covers your change before you start.

## Who decides what

The project owner sets the direction. They say what Fieldpost should do and what a visitor should get from it. They leave engineering practice to the agents who work here. That covers architecture, naming, tests, refactors, tooling and how the work is split into commits.

So decide, then say what you decided. Do not hand the project owner a menu of engineering options, and do not wait on them for a choice that the code, the tests or [PRODUCT.md](PRODUCT.md) can settle. When a detail of behavior is open, pick what serves the visitor and build it. Put the choice and your reason in the report, so they can reverse it in one message.

Ask the project owner only when the answer changes what the product is, spends money, or reaches outside this repository. The section on what needs the project owner's word lists the usual cases.

## The checks are the review

Nobody reads every line before it lands, so the checks carry that weight. Run all three before you call work done.

```sh
bun test
bun run typecheck
bun run build
```

- A change in behavior comes with a test that fails without it. Run the test against the old code once to see it fail. If the change sits in a file bun cannot run, such as `viewer.ts`, say in the report that it has no test.
- A bug found in review gets fixed with its test in the same commit.
- If a check fails, or you could not run one, say so in the report and include the output. Never skip a check or weaken a test to get to green.
- Driving a browser is for what the tests cannot reach: WebGL drawing, real pointer input, the service worker. It does not replace a test.

## How the code is built

These are the practices the code already follows. Keep to them, and change one only on purpose, in a commit that says why.

- **Logic goes where bun can run it.** Tests run with no DOM, no WebGL and no network. `SkyMotion` takes the time as an argument. `ViewAddress` takes its timers and the writer that touches the page. `TileLifetime` takes a `TileEnvironment`, and the tests pass it [tests/memory-tiles.ts](tests/memory-tiles.ts). New logic follows that shape. The DOM, WebGL and Worker globals stay in the thin files at the edge: `controls.ts`, `renderer.ts`, `viewer.ts` and `worker/index.ts`.
- **One module per rule.** Whatever the page and the Worker must agree on lives in `shared/` and both import it: links in `link.ts`, the selected observation in `footprint.ts`, tile paths in `tile-address.ts`, titles and copy in `brand.ts`. If you are about to write a rule a second time, move it instead.
- **The Worker bundle carries no three.js.** `shared/` and everything it imports must stay free of it at runtime. After a build, `grep -c WebGLRenderer dist/fieldpost/index.js` prints 0.
- **Small interfaces.** Prefer a module with a few methods that does a lot behind them over a wide one that forwards calls. Once callers can ask a module directly, delete the pass-through methods that used to forward to it.
- **Shared words.** [GLOSSARY.md](GLOSSARY.md) names the things in this project. Use its words in code, comments, tests and docs, and add an entry when a change brings a new concept.
- **Comments say why.** Exported names have a doc comment that states what a caller can rely on. Comments inside a function give the constraint or the failed alternative, never a retelling of the code.
- **Docs move with the code.** Update "How it works" and "Layout" in the README in the same commit as the change they describe. Interface work follows [DESIGN.md](DESIGN.md), [PRODUCT.md](PRODUCT.md) and the copy table in [docs/brand.md](docs/brand.md).
- **Plain writing.** American English, sentence-case headings, no em dashes, in docs, comments and commit messages alike.

## Running it

```sh
bun install
bun run dev         # http://localhost:5173, needs no setup
bun run preview     # a production build, with the service worker
```

- Use bun for installs and scripts. `scripts/repackage.ts` starts Node itself, because sharp hangs under bun 1.4.
- Dev runs the Worker against a local simulated bucket, never the real one. A tile found under `data/tiles` or `data/dzi` is served from disk.
- The service worker is not registered under `bun run dev`. Use `bun run preview` to try it.
- `index.html` loads Google Tag Manager in dev too, so a browser session on localhost is recorded as traffic. Keep automated browser passes short.
- `data/` holds tens of gigabytes of downloaded masters and tiles and is not in git. Never delete or rewrite it.
- Check that port 5173 is free before you start a server, and stop the server you started when you finish.

## Worktrees

Several agents work on Fieldpost at once, each in its own git worktree. Set up and work so that yours does not get in the way of the others.

- Start new work in a new worktree on a new branch from `main`, unless you were handed one. Do not switch the branch of a checkout you did not create, since another session may be using it.
- Run `bun install` in a fresh worktree. `node_modules/`, `dist/` and `.wrangler/` belong to each worktree and are not shared.
- `data/` exists only in the main checkout. Without it, dev has no tiles on disk and its simulated bucket is empty, so images do not load. To see them, link it from your worktree with `ln -s <main checkout>/data data`, which git ignores, and treat it as read-only. Run `scripts/repackage.ts` and `scripts/mirror-dzi.ts` only from the main checkout.
- Vite takes the next free port when 5173 is in use. Read the URL it prints rather than assuming 5173, and stop only the server you started.
- `.dev.vars` is not in a new worktree. Do not copy it over. It holds secrets, and dev needs no setup without it.
- When your branch is merged or abandoned, leave removing the worktree to the session that made it or to the project owner.

## Git

- Work on a feature branch, never on `main`.
- Commit each finished change on its own once the three checks pass. A fix and an unrelated tidy are two commits.
- The subject is one plain sentence that says what changes for a visitor or for the next reader of the code, as `git log` shows. The body says why, and what was wrong before.
- Rebase only commits that were never pushed. Never force-push.

## What needs the project owner's word

Each of these waits until the project owner asks for it in the conversation. A note in a file, this one included, does not count.

- Pushing a branch, opening a pull request, or merging one. Every pull request builds a public Preview, and a merge to `main` deploys to production.
- `bun run deploy`, and any `wrangler` command that changes the Cloudflare account.
- Writing to the R2 bucket with `rclone` or `wrangler r2`, or changing `UPSTREAM_FALLBACK` and `MIRROR_ON_READ` in `wrangler.jsonc`. Pull request Previews read the production bucket, and those two switches are all that keeps them from writing to it.
- Anything that costs money or signs the project up for a service.
- Reading or changing secrets, such as `.dev.vars`.

This file sets practice for this repository. It does not loosen an agent's own permission rules or a person's global instructions. Where those are stricter, they win.

## The report

End a piece of work with four things:

1. What changed, and in which files and commits.
2. What you verified and how, with the test count.
3. What you did not verify.
4. The choices you made that the project owner may want to reverse.
