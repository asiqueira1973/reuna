// [Equipe] Check-in na porta — seções 5, 10.1, 11.12 e 11.26: /checkin/{evento} (id do evento).
// Exige login (sem sessão vai para /entrar e volta) e ser membro ativo da organização do evento,
// de qualquer papel (recepção inclusive). Câmera lendo QR sem parar, resultado grande, busca por
// nome para quem não tem o celular e desfazer. Quem grava é POST /api/checkin.
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { COPY_CHECKIN, NOME_PRODUTO } from "@/lib/copy";
import { periodoPorExtenso } from "@/lib/datas";
import { getCurrentUser } from "@/server/auth/require-usuario";
import { requireEventoDaPorta } from "@/server/checkin/checkin";
import { db } from "@/server/db/client";
import { errorCode } from "@/server/error-code";
import styles from "@/app/cartao.module.css";
import { Porta } from "./Porta";

export const metadata: Metadata = { title: COPY_CHECKIN.titulo, robots: { index: false, follow: false } };

type Props = PageProps<"/checkin/[evento]">;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function SemPermissao({ volta }: { volta: string }) {
  return (
    <div className={styles.card} role="alert">
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_CHECKIN.titulo}</h1>
      <p className={styles.muted}>{COPY_CHECKIN.semPermissao}</p>
      <div className={styles.buttons}>
        <a className={styles.secondary} href={`/entrar?volta=${encodeURIComponent(volta)}`}>{COPY_CHECKIN.entrarGoogle}</a>
      </div>
    </div>
  );
}

async function Checkin({ params }: Props) {
  const { evento } = await params;
  const volta = `/checkin/${evento}`;
  // Guardião primeiro (5.1): sem sessão, nada do evento é lido.
  const usuario = await getCurrentUser();
  if (!usuario) redirect(`/entrar?volta=${encodeURIComponent(volta)}`);
  if (!UUID.test(evento)) return <SemPermissao volta={volta} />;
  let e;
  try {
    e = await requireEventoDaPorta(usuario.id, evento);
  } catch (err) {
    if (["papel_insuficiente", "nao_encontrado"].includes(errorCode(err))) return <SemPermissao volta={volta} />;
    throw err;
  }
  // Rascunho e cancelado não abrem a porta (a recepção só vê publicados e encerrados, 5).
  if (e.situacao !== "publicado" && e.situacao !== "encerrado") return <SemPermissao volta={volta} />;
  const { data, error } = await db().from("ev_inscricoes").select("checkin_em").eq("evento_id", e.id).eq("situacao", "confirmada");
  if (error) throw error;
  return (
    <Porta
      evento={e.id}
      titulo={e.titulo}
      quando={periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso)}
      total={data.length}
      feitos={data.filter((i) => i.checkin_em).length}
    />
  );
}

export default function CheckinPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Checkin {...props} />
      </Suspense>
    </main>
  );
}
