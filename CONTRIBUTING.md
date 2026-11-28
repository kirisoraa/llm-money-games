# Contributing

Thank you for helping with llm-money-games. The [README](README.md) explains what the project does and how to run it. Before you change code, read these documents:

- [docs/RULES.md](docs/RULES.md): the rules contract. Where the engine, a prompt or a test disagrees with it, it wins.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the layers, determinism, persistence and visibility.
- [docs/DESIGN.md](docs/DESIGN.md): the look of the web app. Read it before any UI change.
- [docs/PROVIDERS.md](docs/PROVIDERS.md): the llama.cpp provider and its checks against a real server.

Use Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`, and install the locked dependencies with `npm ci`.

## Coding rules

1. **Keep the engine pure.** The code in `src/engine` has no I/O: no `node:*` built-ins, no file system, no network and no clock. Its randomness comes only from the seeded generator (ARCHITECTURE.md, sections 1.1 and 2). ESLint enforces the import boundaries for the engine, the players layer and the web layer (`eslint.config.js`). Layers import downward only.
2. **Add tests with each rule change.** When a rule changes, change `docs/RULES.md` first and update the rule's number and tag in section 12 where it applies. Put the tests for that rule in the same commit as the code.
3. **Run `npm run check` before you commit.** It runs the type checks, ESLint, the format check and the tests. CI runs the same command on every push and pull request.
4. **Use the design tokens.** Every colour, font size, spacing value, border width, focus ring and motion duration lives in `src/web/styles/tokens.css`. Components refer to the tokens with `var()`. A hex colour in a `.ts` or `.tsx` file under `src/web` is a mistake (DESIGN.md, sections 3.7 and 7.2).
5. **Inspect screenshots for UI changes.** Run `npm run fixtures && npm run screenshots`, open at least two of the images in `artifacts/screenshots/` in the light and the dark theme, and check that they show the app shell as intended. The images are not committed (DESIGN.md, section 8).
6. **Format with Prettier.** Run `npm run format` to write the changes, and `npm run format:check` to check them. The settings are in `.prettierrc.json` and `.editorconfig`.
7. **Keep generated files out of git.** The folders `runs/`, `artifacts/`, `coverage/`, `dist/` and `node_modules/` are ignored. Do not commit their contents.
8. **Keep the README in step.** If you add, rename or remove an npm script, update the scripts table in the README.

## Tests

- `npm run test` runs the tests once with Vitest. The component tests (`*.test.tsx`) run in jsdom.
- `npm run coverage` runs the tests with the v8 coverage provider.
- `npm run smoke:llamacpp` calls a real llama.cpp server. It is not part of `npm run test`.
- A scripted playthrough of the human reply form in a browser is not in the repository.

## License

By contributing, you agree that your contributions are licensed under the MIT License (see [LICENSE](LICENSE)).
