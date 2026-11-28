# AGENTS.md of "AyaExpTech Alcove"

"AyaExpTech Alcove" is a browser extension that adds a self-contained code editor and tester directly to competitive programming problem pages.

## Rules

You must always adhere to the following:

### Use Vite+

This project is using Vite+, which wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite.
Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.
Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

`vp <name>` runs a built-in command.
`vp run <name>` runs a `package.json` script or a `vite.config.ts` task.
Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things.
Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

- Run `vp run dev:chrome` or `vp run dev:firefox` to start development server.
- Run `vp install` after pulling remote changes and before getting started.
- Run `vp check` to format, lint, type check.
- Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.

### Check README.md

`README.md` is the SSoT.
It contains the product description, contracts, execution paths, directory structure, extension procedures, and implementation details; therefore, be sure to read it before making any changes to the execution environment, language adapters, or test runners.

### Maintain the existing design

The design of execution infrastructure components (such as "Language Adapter," "Code Executor," "Test Runner," and "Website Adapter") is a deliberate approach intended to satisfy specific constraints.
When modifying surrounding code, this design must be maintained.

### UI Design Systems

- Use Preact (+ Preact Signals) as the UI framework, and build the styling using pure CSS.
- Note that `<App />` may have a minimum width of around 500px.
- Please look to Vercel, Cloudflare, VoidZero, and similar examples for design inspiration.
- The color palette shall consist of a monotone base, an accent color (with a hue of `281.44` in the OKLCH color space), and semantic colors.
- Supports both light and dark themes, following the `prefers-color-scheme` directive.
- When incorporating verbal elements into the UI, use Plain/Global English microcopy to ensure it is easily understood by users.
- Maximize the editor area within the UI panel as much as possible.
