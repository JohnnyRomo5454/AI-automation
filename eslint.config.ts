import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["node_modules/", "coverage/", "**/output/", "docs/site/app/devices.js"] },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      // Adapters are async by contract even when an implementation has nothing to await.
      "@typescript-eslint/require-await": "off",
    },
  },
  {
    // The live demo: plain JavaScript for the browser.
    files: ["docs/site/app/**/*.js", "docs/site/modules/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: Object.fromEntries(
        ["document", "window", "location", "history", "localStorage", "sessionStorage", "IntersectionObserver", "URLSearchParams", "matchMedia", "requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "navigator", "innerWidth", "innerHeight", "scrollTo", "scrollY", "addEventListener", "getComputedStyle"].map((name) => [name, "readonly"]),
      ),
    },
  },
  {
    // Modules talk to interfaces only. Tests and demos may build the mocks.
    files: ["modulos/*/src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "core/(crm|ai|messaging)/(?!index\\.ts$|types\\.ts$)",
              message: "Modules must import from the index.ts of core/crm, core/ai or core/messaging, not from a specific adapter.",
            },
            {
              regex: "core/((crm|ai|messaging)/)?index\\.ts$",
              importNames: ["MockCrm", "MockAi", "MockChannel"],
              message: "Modules receive a CrmAdapter, AiAdapter and MessageChannel; they never build one.",
            },
          ],
        },
      ],
    },
  },
);
