import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Prefix a name with `_` when it must stay unused (a required positional
// parameter, a rest sibling, a caught error).
const unusedVarsOptions = {
  argsIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  caughtErrorsIgnorePattern: "^_",
  destructuredArrayIgnorePattern: "^_",
  ignoreRestSiblings: true,
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    rules: {
      // Effects set state only from callbacks (promise, timer, subscription). Derive values
      // during render or update them in the event handler instead.
      'react-hooks/set-state-in-effect': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // Unused code is an error so it cannot grow back.
      '@typescript-eslint/no-unused-vars': ['error', unusedVarsOptions],
    },
  },
  {
    // Scoring files are frozen: onlineValidation tests pin their sha256, so
    // their few unused names stay as warnings instead of being edited.
    files: ["src/lib/analysis/RuleBasedStockAnalyzer.ts", "src/lib/alpha/SignalFusionEngine.ts"],
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', unusedVarsOptions],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
