// Roda os testes de banco (pgTAP) no Supabase local — spec seções 22 e 22.1.
// Recebe: nada. Devolve: código de saída 0 se todos os testes passarem.
// Sobe o Supabase local se ele não estiver rodando. Se a imagem do pg_prove não baixar (rede da
// nuvem, docs/ambiente-nuvem.md, erro 2), usa o pg_prove instalado pelo apt contra o mesmo banco.
import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

const testsDir = "supabase/tests";
const hasTests = existsSync(testsDir) && readdirSync(testsDir, { recursive: true }).some((f) => String(f).endsWith(".sql"));
if (!hasTests) {
  console.log("test:db — nenhum teste em supabase/tests ainda (pulado).");
  process.exit(0);
}
try {
  execSync("supabase status", { stdio: "ignore" });
} catch {
  console.log("test:db — subindo Supabase local…");
  execSync("supabase start", { stdio: "inherit" });
}
// Aplica migrations pendentes sem apagar dados; os testes pgTAP rodam em transação com rollback.
execSync("supabase migration up --local", { stdio: "inherit" });
try {
  execSync("supabase test db", { stdio: "inherit" });
} catch (erro) {
  // Só cai para o pg_prove local se ele existir; senão, repassa a falha.
  try {
    execSync("command -v pg_prove", { stdio: "ignore" });
  } catch {
    throw erro;
  }
  console.log("test:db — supabase test db falhou; tentando o pg_prove local…");
  const dbUrl = "postgresql://postgres:postgres@127.0.0.1:56722/postgres";
  execSync(`psql ${dbUrl} -qc "create extension if not exists pgtap with schema extensions"`, { stdio: "inherit" });
  execSync(`pg_prove -d ${dbUrl} ${testsDir}/*.sql`, {
    stdio: "inherit",
    env: { ...process.env, PGOPTIONS: "--search_path=public,extensions" },
  });
}
