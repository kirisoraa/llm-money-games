// @ts-check
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";

// One "../" segment per folder that separates a file from src/. A file at
// src/engine/a.ts needs one "../" to reach src/, one at src/engine/sub/b.ts needs two.
const UP = "(?:\\.\\./)";

// Nesting depth (folders below src/<area>/) with an exact rule. Deeper files fall
// back to a catch-all rule that bans any climb deep enough to reach src/ from there.
const MAX_DEPTH = 4;

/**
 * Boundary rules for one area of src/. Relative imports are matched by the number
 * of "../" segments, so `./run/x.js` inside src/engine stays allowed while
 * `../run/x.js` from src/players is blocked. Each depth gets its own block because
 * a later flat-config block replaces the rule options of an earlier one.
 *
 * With `allowTypeImports`, an `import type` from a forbidden folder stays allowed.
 * Only the value imports are blocked, because type imports are erased at build time.
 *
 * @param {string} area folder whose files the rules apply to, e.g. "src/engine"
 * @param {string[]} forbiddenDirs top-level src/ folders this area may not import
 * @param {{ paths?: object[], patterns?: object[], allowTypeImports?: boolean }} extra additional restrictions
 * @returns {object[]} flat config blocks
 */
function topLevelBoundary(area, forbiddenDirs, extra) {
  const dirs = `(?:${forbiddenDirs.join("|")})`;
  const names = forbiddenDirs.map((dir) => `src/${dir}`).join(", ");
  const message = `${area} must not import from top-level ${names}.`;
  const ruleFor = (/** @type {string} */ regex) => [
    "error",
    {
      paths: extra.paths ?? [],
      patterns: [
        ...(extra.patterns ?? []),
        { regex, message, allowTypeImports: extra.allowTypeImports ?? false },
      ],
    },
  ];

  /** @type {object[]} */
  const blocks = [];
  for (let depth = 0; depth <= MAX_DEPTH; depth++) {
    blocks.push({
      files: [`${area}/${"*/".repeat(depth)}*.{ts,tsx}`],
      rules: { "no-restricted-imports": ruleFor(`^${UP.repeat(depth + 1)}${dirs}(?:/|$)`) },
    });
  }
  blocks.push({
    files: [`${area}/${"*/".repeat(MAX_DEPTH + 1)}**/*.{ts,tsx}`],
    rules: { "no-restricted-imports": ruleFor(`^${UP}{${MAX_DEPTH + 2},}${dirs}(?:/|$)`) },
  });
  return blocks;
}

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      "dist/",
      "coverage/",
      "runs/",
      "artifacts/",
      "test-results/",
      "playwright-report/",
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  ...topLevelBoundary("src/engine", ["players", "run", "server", "web"], {
    paths: [
      {
        name: "fs",
        message: "src/engine must stay pure: no fs or path imports.",
      },
      {
        name: "path",
        message: "src/engine must stay pure: no fs or path imports.",
      },
    ],
    patterns: [
      {
        group: ["node:*", "node:*/**"],
        message: "src/engine must stay pure: no node:* built-in imports.",
      },
      {
        group: ["fs/**", "path/**"],
        message: "src/engine must stay pure: no fs or path imports.",
      },
    ],
  }),
  ...topLevelBoundary("src/players", ["auth", "run", "server", "web"], {}),
  ...topLevelBoundary("src/web", ["run", "server", "players"], { allowTypeImports: true }),
  eslintConfigPrettier,
);
