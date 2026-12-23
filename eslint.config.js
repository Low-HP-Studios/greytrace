import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".claude"] },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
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
    // One clock for the range (src/game/game-clock.ts). A line that really
    // needs real time says why: "-- real time: <reason>".
    files: ["src/game/**/*.{ts,tsx}"],
    // Real time from start to end by design.
    ignores: [
      "src/game/game-clock.ts",
      "src/game/session-input.ts",
      "src/game/scene/runtime/FrameMeterDriver.tsx",
      "src/game/scene/runtime/FrameRateControl.tsx",
      "src/game/scene/runtime/dynamic-resolution.ts",
      "src/game/scene/runtime/perf-probe.ts",
    ],
    rules: {
      "no-restricted-properties": ["error",
        { object: "performance", property: "now", message: "Use gameNow() from game-clock.ts." },
        { object: "Date", property: "now", message: "Use gameNow() from game-clock.ts." },
      ],
      "no-restricted-syntax": ["error", {
        selector: "MemberExpression[property.name=/^(elapsedTime|getElapsedTime)$/]",
        message: "Use gameNow() from game-clock.ts.",
      }],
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
