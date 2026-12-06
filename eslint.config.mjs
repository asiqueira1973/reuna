import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Ignorados padrão do eslint-config-next.
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "ui/dist/**"]),
]);

export default eslintConfig;
