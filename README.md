# SurveyLab
SurveyLab is an offline-first workspace for local survey records and draft calculations. In guest mode you can manage projects, edit points, draw plans, run traverses, and back up projects in the browser. **Projects → Create sample project** opens a synthetic boundary you can use to try the tools. Proposed MIT license, subject to the repository owner's confirmation.

## Run locally

Use Node.js 24.15 or newer and pnpm 11.22.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. On Windows, use `pnpm.cmd` if PowerShell blocks the pnpm script.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

To use an installed Microsoft Edge browser for the end-to-end tests, set `PLAYWRIGHT_CHANNEL=msedge`.

See [production preview, deployment, and optional cloud setup](docs/DEPLOYMENT.md) and the [current phase status](docs/PROGRESS.md). Coding agents must follow [AGENTS.md](AGENTS.md). Calculations and reports are drafts pending independent professional verification.
