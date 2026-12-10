# Product Discovery Companion

A local web app that guides a product manager through continuous product discovery, based
on Teresa Torres' Opportunity Solution Tree. It suggests questions during live 1:1
interviews and keeps a tree of what was actually said; the PM decides everything.

Current state: the live session (products, sessions with blocks A and B, three suggested
questions per step, session tree, settings). See [architecture](docs/architecture/overview.md)
and the [documentation index](docs/README.md). How we work: [AGENTS.md](AGENTS.md).

## Commands

Run in `app/` (Node.js 22.13 or later; run `npm ci` once).

| Operation | Command | Notes |
| --- | --- | --- |
| Install dependencies | `npm ci` | From the committed lockfile. |
| Run the app | `npm start` | Builds the UI and serves it at `http://127.0.0.1:4317`; data in `%APPDATA%\discovery-companion` (override with `DC_DATA_DIR`, port with `DC_PORT`). |
| Develop | `npm run dev:server` and `npm run dev:web` | Server with reload on port 4317; UI with hot reload on Vite's port, proxying `/api`. |
| Type check | `npm run typecheck` | Whole app and tests. |
| Tests | `npm test` | Storage, engine, providers, HTTP API and UI; no network. |
| Build | `npm run build` | Production UI in `app/dist/web`. |
| Guide quality check | `npm run eval:guide [-- model]` | Manual; needs a logged-in `claude` CLI; uses the Claude plan. |

CI (`.github/workflows/app.yml`) runs `npm ci`, typecheck, tests and build on every pull
request and on pushes to `main`.

## AI providers

- **Claude Code (default):** runs the local `claude` CLI with your Claude login and the model
  chosen in Settings (sonnet by default; haiku, opus). No API key. Sign in once with
  `claude auth login`. On Windows the app finds `claude.exe` by itself (on the PATH, behind the
  npm `claude.cmd`, or in `%USERPROFILE%\.local\bin`); set `DC_CLAUDE_BIN` only to use another one.
- **Simulated:** local templates, no AI, no network. For tests and development only: hidden
  from Settings unless the app is started with `DC_SIMULATED=1`.
- An API-key provider can be added later behind the same interface.

## License and credits

The code is under the [MIT license](LICENSE), except the parts that adapt text by Dean Peters,
which are under CC BY-NC-SA 4.0 (non-commercial use only): see [CREDITS.md](CREDITS.md).
