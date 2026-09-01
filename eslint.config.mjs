import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  // 同時套用 Next.js 的效能與 TypeScript 規則，讓頁面、Route Handler 共用檢查基準。
  ...nextVitals,
  ...nextTs,
  // 明列 Next.js 的預設忽略範圍，避免產生檔進入 lint。
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
