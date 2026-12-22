import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".claude"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    // The simulation runs anywhere (Node, a server): plain code with its time
    // and its random numbers passed in.
    files: ["src/sim/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["react", "react-dom", "react/*", "react-dom/*", "@react-three/*", "three", "three/*", "**/game/**"],
          message: "src/sim must not depend on the renderer or the game.",
        }],
      }],
      "no-restricted-globals": ["error", "window", "document", "performance", "navigator", "localStorage", "requestAnimationFrame", "setTimeout", "setInterval"],
      "no-restricted-properties": ["error",
        { object: "Math", property: "random", message: "Take a RandomSource instead." },
        { object: "Date", property: "now", message: "Take the time as a parameter." },
      ],
    },
  },
);
