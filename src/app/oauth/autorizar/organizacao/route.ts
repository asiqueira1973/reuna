// POST /oauth/autorizar/organizacao — consentimento, passo 4 (6.4; regras 11.21 e 11.22): cria a
// organização (quem cria vira administrador) e volta à tela já com ela escolhida. Erro de regra
// (limite, endereço em uso, campos) volta à tela com a mensagem. Exige sessão, Termos e Origin.
import { NextResponse, type NextRequest } from "next/server";
import { requireUsuario } from "@/server/auth/require-usuario";
import { DomainError } from "@/server/http";
import { errorCode } from "@/server/error-code";
import { ERROS } from "@/lib/copy";
import { authorizeParamsFrom, consentUrl } from "@/server/oauth/authorize";
import { NovaOrganizacao, createOrganization } from "@/server/org/organizations";

export async function POST(req: NextRequest) {
  const usuario = await requireUsuario(req);
  if (usuario instanceof Response) return usuario;
  const form = await req.formData().catch(() => null);
  const p = authorizeParamsFrom(form);
  const volta = (erro?: string, org?: string) => {
    const url = new URL(consentUrl(p, erro), req.url);
    if (org) url.searchParams.set("org", org);
    return NextResponse.redirect(url, 303);
  };
  const dados = NovaOrganizacao.safeParse({ nome: form?.get("nome"), slug: form?.get("slug"), email_contato: form?.get("email_contato") });
  if (!dados.success) return volta("organizacao_invalida");
  try {
    await createOrganization(usuario, dados.data);
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    if (codigo in ERROS) return volta(codigo);
    console.error("rota_falhou", codigo);
    return volta("generico");
  }
  return volta(undefined, dados.data.slug);
}
