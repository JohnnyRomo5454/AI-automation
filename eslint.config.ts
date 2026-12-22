import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["node_modules/", "coverage/", "**/output/"] },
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
    // Modules talk to interfaces only. Tests and demos may build the mocks.
    files: ["modulos/*/src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "core/(crm|ai)/(?!index\\.ts$|types\\.ts$)",
              message: "Modules must import from core/crm/index.ts or core/ai/index.ts, not from a specific adapter.",
            },
            {
              regex: "core/((crm|ai)/)?index\\.ts$",
              importNames: ["MockCrm", "MockAi"],
              message: "Modules receive a CrmAdapter / AiAdapter; they never build one.",
            },
          ],
        },
      ],
    },
  },
);
