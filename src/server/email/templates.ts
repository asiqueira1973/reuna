// Modelos de e-mail — seções 15 (texto em copy.ts) e 16 (HTML simples, fundo branco, título
// grande, botão em pílula, rodapé discreto), como no Vaga Aberta. Todo valor variável passa por
// escapeHtml.
import "server-only";
import { COPY_EMAIL, PAPEL_ROTULO } from "@/lib/copy";
import type { Papel } from "@/lib/limits";

// Escapa texto para HTML. Recebe: texto livre. Devolve: texto seguro dentro de tags.
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Moldura comum: título, parágrafos, botão (opcional), parágrafos depois do botão e rodapé.
function layout(titulo: string, paragrafos: string[], botao: { texto: string; url: string } | null, depois: string[], rodape: string): string {
  const p = (t: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1d1d1f">${escapeHtml(t)}</p>`;
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:32px 16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',sans-serif">
<div style="max-width:520px;margin:0 auto">
<h1 style="margin:0 0 20px;font-size:26px;letter-spacing:-0.02em;color:#1d1d1f">${escapeHtml(titulo)}</h1>
${paragrafos.map(p).join("")}
${botao ? `<p style="margin:24px 0"><a href="${escapeHtml(botao.url)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#0071e3;color:#ffffff;font-weight:600;text-decoration:none">${escapeHtml(botao.texto)}</a></p>` : ""}
${depois.map(p).join("")}
<p style="margin:32px 0 0;font-size:12px;color:#6e6e73">${escapeHtml(rodape)}</p>
</div></body></html>`;
}

// convite_membro (15). Recebe: organização, quem convidou, papel e o link /convite/{token}.
export function conviteMembro(p: { organizacao: string; quemConvidou: string; papel: Papel; url: string }) {
  const c = COPY_EMAIL.conviteMembro;
  const assunto = c.assunto(p.organizacao);
  const corpo = c.corpo(p.quemConvidou, p.organizacao, PAPEL_ROTULO[p.papel].rotulo.toLowerCase());
  const rodape = COPY_EMAIL.rodape(p.organizacao);
  return {
    assunto,
    html: layout(assunto, [corpo], { texto: c.botao, url: p.url }, [c.validade], rodape),
    texto: `${corpo}\n\n${c.botao}: ${p.url}\n\n${c.validade}\n\n${rodape}`,
  };
}
