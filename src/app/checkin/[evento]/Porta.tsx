"use client";
// Leitor da porta (/checkin/{evento}; seções 10.1, 11.12, 11.26, 17). Liga a câmera traseira e lê
// QR sem parar: BarcodeDetector quando o navegador tem (Chrome Android) e, se não tem (Safari
// iOS), jsQR sobre um quadro reduzido do vídeo. O mesmo código não é reenviado por 3 s. Cada
// leitura vai para POST /api/checkin; o resultado aparece grande. Quem não tem o celular é achado
// pelo nome. Nada fica gravado no navegador.
import { useCallback, useEffect, useRef, useState } from "react";
import { COPY_CHECKIN as C } from "@/lib/copy";
import cartao from "@/app/cartao.module.css";
import styles from "./porta.module.css";

type Props = { evento: string; titulo: string; quando: string; total: number; feitos: number };
type Resultado = { resultado: string; mensagem: string; inscricao_id?: string | null };
type Pessoa = { id: string; nome: string; checkin_em: string | null };
type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

const REPETIDO_MS = 3000;
const INTERVALO_MS = 120;
const LADO = 480; // lado do quadro analisado pelo jsQR: rápido o bastante e ainda nítido

async function enviar(corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch("/api/checkin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) return { resultado: "erro", mensagem: String(json.mensagem ?? C.resultado.nao_encontrado) };
  return json;
}

const classe = (r: string) => (r === "ok" || r === "desfeito" ? styles.ok : r === "ja_entrou" ? styles.ja_entrou : styles.erro);

export function Porta({ evento, titulo, quando, total, feitos: feitosIniciais }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const ultimo = useRef<{ codigo: string; em: number }>({ codigo: "", em: 0 });
  const ocupado = useRef(false);
  const [camera, setCamera] = useState<"desligada" | "ligada" | "negada" | "indisponivel">("desligada");
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [feitos, setFeitos] = useState(feitosIniciais);
  const [busca, setBusca] = useState("");
  const [achados, setPessoas] = useState<Pessoa[]>([]);
  const pessoas = busca.trim().length >= 2 ? achados : [];

  const registrar = useCallback(
    async (corpo: Record<string, unknown>) => {
      const r = (await enviar({ evento, ...corpo })) as Resultado;
      setResultado(r);
      if (r.resultado === "ok") {
        setFeitos((n) => n + 1);
        navigator.vibrate?.(80);
      }
      if (r.resultado === "desfeito") setFeitos((n) => Math.max(0, n - 1));
      return r;
    },
    [evento],
  );

  // Laço da câmera: um quadro a cada INTERVALO_MS, um envio por vez.
  useEffect(() => {
    if (camera !== "ligada") return;
    const v = video.current!;
    let parar = false;
    let timer: ReturnType<typeof setTimeout>;
    const Nativo = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = Nativo ? new Nativo({ formats: ["qr_code"] }) : null;
    const canvas = document.createElement("canvas");
    const ctx2d = canvas.getContext("2d", { willReadFrequently: true });
    let jsQR: typeof import("jsqr").default | null = null;
    if (!detector) void import("jsqr").then((m) => (jsQR = m.default));

    const ler = async (): Promise<string | null> => {
      if (v.readyState < 2) return null;
      if (detector) return (await detector.detect(v))[0]?.rawValue ?? null;
      if (!jsQR || !ctx2d) return null;
      const escala = Math.min(1, LADO / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * escala);
      canvas.height = Math.round(v.videoHeight * escala);
      ctx2d.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx2d.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
    };
    const passo = async () => {
      if (parar) return;
      try {
        const codigo = ocupado.current ? null : await ler();
        const agora = Date.now();
        if (codigo && !(codigo === ultimo.current.codigo && agora - ultimo.current.em < REPETIDO_MS)) {
          ultimo.current = { codigo, em: agora };
          ocupado.current = true;
          await registrar({ acao: "codigo", codigo }).finally(() => (ocupado.current = false));
        }
      } catch {
        // quadro ruim: tenta o próximo
      }
      timer = setTimeout(passo, INTERVALO_MS);
    };
    void passo();
    return () => {
      parar = true;
      clearTimeout(timer);
    };
  }, [camera, registrar]);

  // Desliga a câmera ao sair da página.
  useEffect(() => () => (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop()), []);

  async function ligar() {
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("indisponivel");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      video.current!.srcObject = s;
      await video.current!.play();
      setCamera("ligada");
    } catch {
      setCamera("negada");
    }
  }

  // Busca por nome com uma pausa curta entre as teclas.
  useEffect(() => {
    if (busca.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await enviar({ evento, acao: "buscar", texto: busca });
      setPessoas((r.pessoas as Pessoa[]) ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [busca, evento, feitos]);

  return (
    <div className={styles.porta}>
      <div className={styles.topo}>
        <h1 className={styles.titulo}>{titulo}</h1>
        <p className={styles.contagem} aria-live="polite">{C.contagem(feitos, total)}</p>
      </div>
      <p className={cartao.muted}>{quando}</p>
      <video ref={video} className={styles.video} playsInline muted hidden={camera !== "ligada"} />
      {camera === "ligada" ? <p className={cartao.muted}>{C.camera}</p> : null}
      {camera === "desligada" ? (
        <button className={cartao.primary} type="button" onClick={ligar}>{C.cameraLigar}</button>
      ) : null}
      {camera === "negada" || camera === "indisponivel" ? (
        <p className={cartao.error} role="alert">{camera === "negada" ? C.cameraNegada : C.cameraIndisponivel}</p>
      ) : null}
      <p className={`${styles.resultado} ${resultado ? classe(resultado.resultado) : styles.neutro}`} role="status" aria-live="assertive">
        {resultado?.mensagem ?? C.proximo}
      </p>
      {resultado?.resultado === "ok" && resultado.inscricao_id ? (
        <button className={cartao.secondary} type="button" onClick={() => registrar({ acao: "desfazer", inscricao: resultado.inscricao_id })}>
          {C.desfazer}
        </button>
      ) : null}
      <label className={cartao.field}>
        <span className={cartao.label}>{C.buscar}</span>
        <input className={cartao.input} value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" enterKeyHint="search" maxLength={120} />
        <span className={cartao.hint}>{C.buscarDica}</span>
      </label>
      {pessoas.length ? (
        <ul className={styles.lista}>
          {pessoas.map((p) => (
            <li key={p.id}>
              <span className={styles.nome}>{p.nome}</span>
              {p.checkin_em ? (
                <button className={cartao.secondary} type="button" onClick={() => registrar({ acao: "desfazer", inscricao: p.id })}>{C.desfazer}</button>
              ) : (
                <button className={cartao.primary} type="button" onClick={() => registrar({ acao: "inscricao", inscricao: p.id })}>{C.entrar}</button>
              )}
            </li>
          ))}
        </ul>
      ) : busca.trim().length >= 2 ? (
        <p className={cartao.muted}>{C.ninguem}</p>
      ) : null}
    </div>
  );
}
