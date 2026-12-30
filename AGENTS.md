# Repository Guidelines

## Layout

Bun workspaces:

- `packages/auth`: `@exwave-nexus/auth`, the core. Entries: `.` (browser and
  route clients), `./messages` and `./server`.
- `packages/auth-react`: `@exwave-nexus/auth-react`, the provider, hooks and
  gates.
- `packages/auth-nextjs`: `@exwave-nexus/auth-nextjs`. Entries: `.` (the
  server helper: cookie session, route handlers, proxy) and `./client` (the
  React provider wired to the App Router).
- `packages/auth-mock`: `@exwave-nexus/auth-mock`, the in-memory Auth API and
  its `exwave-auth-mock` CLI.
- `packages/create`: `create-exwave` (`npm create exwave`), and
  `templates/{next,vite,next-shadcn}`: the apps it copies, which are also the
  dev playgrounds and workspace members. `next` and `vite` use no UI library:
  plain React and one stylesheet, and `shared/` holds what both copy (the auth
  screens, the stylesheet, the logo). `next-shadcn` is the registry's
  exwave-app, ready to run: all but its config comes from `registry/`.
- `registry/`: the shadcn registry, for apps that use shadcn/ui.
  `registry/exwave/*` are the components, `registry/next/*` the pages and
  wiring the auth-nextjs block adds, `registry/next-app/*` the rest of the
  full app (exwave-app), whose `app/globals.css` also holds the Exwave theme
  that exwave-theme and exwave-app ship, `registry/ui/*` shadcn's own
  primitives (only to typecheck against: it's a private workspace), and
  `registry/public/r/*` the built JSON the website serves.
- `tests/`: the packages tested together (private, never published): the
  clients, the route handler, Next.js and React against the mock, through
  the packages' public entry points.
- `scripts/`: the shared build, stage, version, registry, bundle-size and
  smoke scripts.

Every package publishes its own `README.md`; the root one is the
repository's.

The core has no framework: it must run in browsers, Bun and Node, and its `.`
and `./messages` entries have no runtime dependencies (`jose` is only for
`./server`). Each framework gets its own package, `@exwave-nexus/auth-<name>`
(`auth-vue`, `auth-svelte`…), which depends on the core (and on
`@exwave-nexus/auth-react` when it's a React framework), takes the framework
as a peer dependency, and uses only the core's public entries. Adding one: a
new `packages/auth-<name>` like `packages/auth-react` (its own `build.ts`,
`tsconfig.build.json` pointing at the core's `dist/`, and README), then list
it in the root `stage` script, `ci.yml`, `release.yml` and `scripts/smoke.ts`.
Each client stays under 6 KB min+gz and `@exwave-nexus/auth-react` under
10 KB (`bun run size`, enforced by a test).

## Commands

- `bun install` (respects `minimumReleaseAge` in `bunfig.toml`: dependencies
  must be a week old)
- `bun run lint`, `bun run format` (Biome is the source of truth)
- `bun run typecheck`, `bun test`, `bun run build` (packages and templates)
- `bun run mock`, `bun run dev:next`, `bun run dev:vite`,
  `bun run dev:next-shadcn`
- `bun run templates:sync` after changing `packages/create/shared/*` or
  `registry/` (copies them into the templates), `bun run templates:check`
- `bun run registry:build` after changing `registry/` (rebuilds
  `registry/public/r`)
- `bun run stage` (builds everything, then writes what a release publishes to
  each `packages/*/publish/`)
- `bun run smoke` (slow, needs the network: npm-installs the staged tarballs
  into apps made by create-exwave, a fresh shadcn app and one `shadcn
  create` makes from exwave-app, builds them, and signs in against the mock)
- `bun run check-versions` (every package shares one version)

## Conventions

Strict TypeScript, ES modules, kebab-case files, tests next to the code as
`*.test.ts(x)` run by `bun test`; never the network. A package's own tests
use only its own code and fakes (`packages/auth/src/test-utils.ts`: clock,
Web Locks, BroadcastChannel, shared storage). `@exwave-nexus/auth` never
depends on `@exwave-nexus/auth-mock`, not even for development (the mock
depends on it): tests that need the mock go in `tests/`, where
`tests/harness.ts` sets up both clients, the route client through
`handleAuthRequest`. React tests register happy-dom for their own file only.

Each package builds with `scripts/build-lib.ts`. Its `forbid` lists keep
frameworks and jose out of the core, and server code out of
`@exwave-nexus/auth-nextjs/client`; the build fails when one leaks in. Build
the core first: the other packages' declarations point at its `dist/` (`bun
run build` runs the workspaces in dependency order).

The screens come twice: plain in `packages/create/shared/components/exwave/`
(the `next` and `vite` templates) and as shadcn components in
`registry/exwave/` (the registry and `next-shadcn`). Edit them there, then
`bun run templates:sync` and `bun run registry:build`. Keep their logic in the hooks (fixes reach
people through npm) and the components to markup, and change both when the
markup's behavior changes. The templates' screens may only use React,
`@exwave-nexus/auth` and `@exwave-nexus/auth-react`, plus `@/lib/local-mock`,
which each template provides.

The player API contract lives in exwave-auth (v0.7.0,
`/orbit/v1/platforms/:platformId/…`). When it changes, update the mock with
it. For Next.js APIs, read
`packages/create/templates/next/node_modules/next/dist/docs` for the
installed version.

"User" is the signed-in account; "player access token" (PAT) is the
short-lived token games use, and keeps its name.

Concise, imperative commit subjects. PRs say why, and how it was verified.

## Releases

The packages share one version and are public on npm. Bump `version` in
every `packages/*/package.json`, run `bun install` and `bun run
registry:build`, and merge to `main`. Then push the matching tag from that
commit (`git tag v0.3.0 && git push origin v0.3.0`): the Release workflow
checks it, runs the checks and the smoke test, and publishes to npm,
dependencies first. If a job fails, rerun it: versions already on npm are
skipped.

There is no npm token. Each package trusts this repository's `release.yml` and
its `npm` environment, which only `v*` tags can use (npm calls this [trusted
publishing](https://docs.npmjs.com/trusted-publishers)). For a new package,
publish its first version by hand, then run `npm trust github <package> --repo
exwave-nexus/exwave-auth-js --file release.yml --env npm --allow-publish`. Its
next version must be published within 2 days, or npm drops the setup.

The repository is public, so its workflows run on GitHub's hosted runners
(`ubuntu-latest`): the org's `exwave-root` runners never take public
repositories' jobs. Published versions can't be
overwritten. After a release, the website copies `registry/public/r` (see its
`scripts/sync-registry.ts`).
