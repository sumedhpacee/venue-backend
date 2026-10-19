import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["node_modules/", "build/", "dist/", "scripts/", "test-*.js"],
  },
  js.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": "off",
    },
  },
];
