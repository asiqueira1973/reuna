// Métricas de uso no Visão de Produto (seção 17, "medir o uso"). Manda um evento por ação
// relevante para https://api.visaodeproduto.com.br/functions/v1/ingest com a chave
// VISAO_API_KEY (segredo, só no servidor). Sem a chave (local, testes) não faz nada.
// Nunca atrasa nem derruba a ação do usuário: roda depois da resposta (after) e engole erros.
// Privacidade: organizador entra pelo e-mail da conta (é usuário do produto); quem se inscreve
// pela página entra só por um apelido (hash do e-mail), sem dado pessoal.
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";

const URL_INGEST = "https://api.visaodeproduto.com.br/functions/v1/ingest";

export type EventoUso = {
  nome: `reuna_${string}`;
  distinctId: string;
  tela: string;
  descricao: string;
  propriedades?: Record<string, string | number | boolean | null>;
};

// Apelido estável e não reversível para quem não é usuário do produto (inscrito pela página).
export function apelido(email: string): string {
  return "inscrito:" + createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 16);
}

// Envia de fato (timeout de 3 s). Falha vira só um log curto, sem a chave.
async function enviar(e: EventoUso, chave: string): Promise<void> {
  try {
    const res = await fetch(URL_INGEST, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": chave },
      body: JSON.stringify({
        eventos: [
          {
            id: randomUUID(),
            nome: e.nome,
            distinct_id: e.distinctId,
            ocorrido_em: new Date().toISOString(),
            tela: e.tela,
            descricao: e.descricao,
            propriedades: e.propriedades ?? {},
          },
        ],
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) console.warn("visao_falhou", res.status);
  } catch {
    console.warn("visao_falhou", "rede");
  }
}

// Registra um evento de uso. Recebe: o evento. Não devolve nada e nunca lança.
export function registrarUso(e: EventoUso): void {
  const chave = process.env.VISAO_API_KEY;
  if (!chave) return;
  try {
    after(() => enviar(e, chave));
  } catch {
    // Fora de uma requisição (script, teste): manda sem esperar.
    void enviar(e, chave);
  }
}
