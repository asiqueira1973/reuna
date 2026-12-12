// Ícones do site (pedido do Alexandre em 12/12/2026: site mais divertido, com ícones). Traço de 2px
// em grade de 24, no estilo de linha da seção 16, desenhados aqui para não trazer dependência.
// `Icone` recebe o nome e devolve o <svg> decorativo (aria-hidden: o texto ao lado já diz o que é).
import type { ReactNode } from "react";

const TRACOS: Record<string, ReactNode> = {
  calendario: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  pessoas: <><circle cx="9" cy="7" r="4" /><path d="M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16 3.2a4 4 0 0 1 0 7.6M22 21v-1a5 5 0 0 0-3.5-4.8" /></>,
  email: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>,
  ingresso: <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4zM14 5v2M14 11v2M14 17v2" />,
  check: <><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></>,
  conversa: <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5" />,
  brilho: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15v4M17 17h4M5 2v3M3.5 3.5h3" />,
  sol: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  microfone: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4M8 22h8" /></>,
  bolo: <path d="M4 21h16M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7M5 16.5c1.5 0 1.5-1 3.5-1s2 1 3.5 1 1.5-1 3.5-1 2 1 3.5 1M12 12V8M12 4.5v.5" />,
  bandeira: <path d="M5 22V3M5 4h12l-2.5 4L17 12H5" />,
  notebook: <><rect x="4" y="4" width="16" height="11" rx="2" /><path d="M2 20h20" /></>,
  livro: <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />,
  megafone: <path d="M3 10v4a1 1 0 0 0 1 1h3l6 4V5L7 9H4a1 1 0 0 0-1 1zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" />,
};

export type NomeIcone = keyof typeof TRACOS;

// Ícone de linha. `tamanho` em px (padrão 22).
export function Icone({ nome, tamanho = 22, className }: { nome: string; tamanho?: number; className?: string }) {
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {TRACOS[nome] ?? TRACOS.brilho}
    </svg>
  );
}
