// Métricas de uso no Visão de Produto (seção 21). Manda um evento por ação
// relevante para https://api.visaodeproduto.com.br/functions/v1/ingest com a chave
// VISAO_API_KEY (segredo, só no servidor). Sem a chave (local, testes) não faz nada.
// Nunca atrasa nem derruba a ação do usuário: roda depois da resposta (after) e engole erros.
// Privacidade (seção 21: "sem dado pessoal"): ninguém vai pelo e-mail. Quem tem conta entra por
// um apelido do id interno; quem se inscreve pela página, por um apelido do e-mail (hash).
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

const hash = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);

// Apelido estável e não reversível de quem tem conta (organizador, equipe, participante pela IA).
export function apelidoUsuario(usuarioId: string): string {
  return "usuario:" + hash(usuarioId);
}

// Apelido estável e não reversível de quem se inscreve pela página (sem conta).
export function apelido(email: string): string {
  return "inscrito:" + hash(email.trim().toLowerCase());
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
