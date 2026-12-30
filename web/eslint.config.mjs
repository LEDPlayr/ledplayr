import betterTailwindcss from "eslint-plugin-better-tailwindcss";

import js from "@eslint/js";
import typescriptEslint from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import esLintConfigPrettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import parser from "svelte-eslint-parser";
import ts from "typescript-eslint";

/** @type {import('eslint').Linter.Config[] } */
export default [
  {
    ignores: [
      "**/.DS_Store",
      "**/node_modules",
      "build",
      "build-mcp",
      // A copy of three's Draco decoder, kept as it is
      "static/draco",
      ".svelte-kit",
      "package",
      "**/.env",
      "**/.env.*",
      "!**/.env.example",
      "**/pnpm-lock.yaml",
      "**/package-lock.json",
      "**/yarn.lock",
      "src/lib/client/**",
    ],
  },

  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs.recommended,
  esLintConfigPrettier,

  {
    plugins: {
      "@typescript-eslint": typescriptEslint,
    },

    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },

      parser: tsParser,
      ecmaVersion: "latest",
      sourceType: "module",

      parserOptions: {
        extraFileExtensions: [".svelte"],
      },
    },

    rules: {
      "no-unused-vars": "off",

      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],

      "svelte/no-at-html-tags": "warn",
    },
  },

  {
    files: [
      "**/*.svelte",
      "*.svelte",
      "**/*.svelte.js",
      "*.svelte.js",
      "**/*.svelte.ts",
      "*.svelte.ts",
      "src/lib/client/**",
    ],

    languageOptions: {
      parser: parser,
      ecmaVersion: "latest",
      sourceType: "module",

      parserOptions: {
        parser: "@typescript-eslint/parser",
      },
    },
  },

  {
    files: ["**/*.svelte"],

    plugins: {
      "better-tailwindcss": betterTailwindcss,
    },

    settings: {
      "better-tailwindcss": {
        entryPoint: "src/app.css",
      },
    },

    rules: {
      "better-tailwindcss/enforce-canonical-classes": "error",
      "better-tailwindcss/no-conflicting-classes": "error",
      "better-tailwindcss/no-deprecated-classes": "error",
      "better-tailwindcss/no-duplicate-classes": "error",
      "better-tailwindcss/no-unknown-classes": [
        "error",
        {
          // daisyUI classes that only exist nested inside another component's
          // styles, so the plugin can't find them
          ignore: ["^drawer-overlay$", "^dropdown-content$", "^tab-active$"],
        },
      ],
    },
  },
];
