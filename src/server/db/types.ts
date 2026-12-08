// Gerado por `npm run db:types` (supabase gen types). Não editar à mão.
import "server-only";


export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ev_acoes_pendentes": {
                  Row: {
                    "acao": string,"confirmada_em": string | null,"criado_em": string,"expira_em": string,"id": string,"organizacao_id": string | null,"parametros": NonNullable<Json>,"resumo": string,"token_hash": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acao": string,"confirmada_em"?: string | null,"criado_em"?: string,"expira_em": string,"id"?: string,"organizacao_id"?: string | null,"parametros"?: NonNullable<Json>,"resumo": string,"token_hash": string,"usuario_id": string
                  }
                  Update: {
                    "acao"?: string,"confirmada_em"?: string | null,"criado_em"?: string,"expira_em"?: string,"id"?: string,"organizacao_id"?: string | null,"parametros"?: NonNullable<Json>,"resumo"?: string,"token_hash"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_acoes_pendentes_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_acoes_pendentes_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_convites": {
                  Row: {
                    "aceito_em": string | null,"cancelado_em": string | null,"convidado_por": string,"criado_em": string,"email": string,"expira_em": string,"id": string,"organizacao_id": string,"papel": Database["public"]['Enums']["ev_papel"],"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aceito_em"?: string | null,"cancelado_em"?: string | null,"convidado_por": string,"criado_em"?: string,"email": string,"expira_em": string,"id"?: string,"organizacao_id": string,"papel": Database["public"]['Enums']["ev_papel"],"token_hash": string
                  }
                  Update: {
                    "aceito_em"?: string | null,"cancelado_em"?: string | null,"convidado_por"?: string,"criado_em"?: string,"email"?: string,"expira_em"?: string,"id"?: string,"organizacao_id"?: string,"papel"?: Database["public"]['Enums']["ev_papel"],"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_convites_convidado_por_fkey"
      columns: ["convidado_por"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_convites_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_credenciais": {
                  Row: {
                    "cliente_id": string,"criado_em": string,"escopos": (string)[],"id": string,"organizacao_id": string | null,"prefixo": string,"revogada_em": string | null,"ui_cliente": string | null,"ultimo_uso_em": string | null,"usuario_id": string,"valor_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"criado_em"?: string,"escopos": (string)[],"id"?: string,"organizacao_id"?: string | null,"prefixo": string,"revogada_em"?: string | null,"ui_cliente"?: string | null,"ultimo_uso_em"?: string | null,"usuario_id": string,"valor_hash": string
                  }
                  Update: {
                    "cliente_id"?: string,"criado_em"?: string,"escopos"?: (string)[],"id"?: string,"organizacao_id"?: string | null,"prefixo"?: string,"revogada_em"?: string | null,"ui_cliente"?: string | null,"ultimo_uso_em"?: string | null,"usuario_id"?: string,"valor_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_credenciais_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "ev_oauth_clientes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_credenciais_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_credenciais_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_eventos": {
                  Row: {
                    "atualizado_em": string,"busca": unknown,"cancelado_em": string | null,"capacidade": number,"cidade": string | null,"criado_em": string,"criado_por": string,"descricao": string,"endereco": string | null,"fim_em": string,"formato": Database["public"]['Enums']["ev_formato"],"fuso": string,"id": string,"inicio_em": string,"inscricoes_abrem_em": string | null,"inscricoes_fecham_em": string | null,"link_online": string | null,"lista_espera_ativa": boolean,"local_nome": string | null,"motivo_cancelamento": string | null,"organizacao_id": string,"publicado_em": string | null,"situacao": Database["public"]['Enums']["ev_situacao_evento"],"slug": string,"titulo": string,"uf": string | null,"visibilidade": Database["public"]['Enums']["ev_visibilidade"]
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"busca"?: never,"cancelado_em"?: string | null,"capacidade": number,"cidade"?: string | null,"criado_em"?: string,"criado_por": string,"descricao"?: string,"endereco"?: string | null,"fim_em": string,"formato": Database["public"]['Enums']["ev_formato"],"fuso"?: string,"id"?: string,"inicio_em": string,"inscricoes_abrem_em"?: string | null,"inscricoes_fecham_em"?: string | null,"link_online"?: string | null,"lista_espera_ativa"?: boolean,"local_nome"?: string | null,"motivo_cancelamento"?: string | null,"organizacao_id": string,"publicado_em"?: string | null,"situacao"?: Database["public"]['Enums']["ev_situacao_evento"],"slug": string,"titulo": string,"uf"?: string | null,"visibilidade"?: Database["public"]['Enums']["ev_visibilidade"]
                  }
                  Update: {
                    "atualizado_em"?: string,"busca"?: never,"cancelado_em"?: string | null,"capacidade"?: number,"cidade"?: string | null,"criado_em"?: string,"criado_por"?: string,"descricao"?: string,"endereco"?: string | null,"fim_em"?: string,"formato"?: Database["public"]['Enums']["ev_formato"],"fuso"?: string,"id"?: string,"inicio_em"?: string,"inscricoes_abrem_em"?: string | null,"inscricoes_fecham_em"?: string | null,"link_online"?: string | null,"lista_espera_ativa"?: boolean,"local_nome"?: string | null,"motivo_cancelamento"?: string | null,"organizacao_id"?: string,"publicado_em"?: string | null,"situacao"?: Database["public"]['Enums']["ev_situacao_evento"],"slug"?: string,"titulo"?: string,"uf"?: string | null,"visibilidade"?: Database["public"]['Enums']["ev_visibilidade"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_eventos_criado_por_fkey"
      columns: ["criado_por"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_eventos_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_inscricoes": {
                  Row: {
                    "anonimizada_em": string | null,"atualizado_em": string,"cancelada_em": string | null,"cancelada_por": Database["public"]['Enums']["ev_cancelada_por"] | null,"checkin_em": string | null,"checkin_por": string | null,"confirmada_em": string | null,"criado_em": string,"dados_codigo_ate": string | null,"dados_codigo_hash": string | null,"dados_codigo_tentativas": number,"email": string,"email_token_hash": string | null,"evento_id": string,"id": string,"ingresso_chat_hash": string | null,"ingresso_token_hash": string | null,"ingresso_versao": number,"nome": string,"origem": Database["public"]['Enums']["ev_origem_inscricao"],"pendente_ate": string | null,"posicao_espera": number | null,"reemissao_ate": string | null,"reemissao_token_hash": string | null,"segura_vaga": boolean | null,"situacao": Database["public"]['Enums']["ev_situacao_inscricao"],"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "anonimizada_em"?: string | null,"atualizado_em"?: string,"cancelada_em"?: string | null,"cancelada_por"?: Database["public"]['Enums']["ev_cancelada_por"] | null,"checkin_em"?: string | null,"checkin_por"?: string | null,"confirmada_em"?: string | null,"criado_em"?: string,"dados_codigo_ate"?: string | null,"dados_codigo_hash"?: string | null,"dados_codigo_tentativas"?: number,"email": string,"email_token_hash"?: string | null,"evento_id": string,"id"?: string,"ingresso_chat_hash"?: string | null,"ingresso_token_hash"?: string | null,"ingresso_versao"?: number,"nome": string,"origem": Database["public"]['Enums']["ev_origem_inscricao"],"pendente_ate"?: string | null,"posicao_espera"?: number | null,"reemissao_ate"?: string | null,"reemissao_token_hash"?: string | null,"segura_vaga"?: boolean | null,"situacao": Database["public"]['Enums']["ev_situacao_inscricao"],"usuario_id"?: string | null
                  }
                  Update: {
                    "anonimizada_em"?: string | null,"atualizado_em"?: string,"cancelada_em"?: string | null,"cancelada_por"?: Database["public"]['Enums']["ev_cancelada_por"] | null,"checkin_em"?: string | null,"checkin_por"?: string | null,"confirmada_em"?: string | null,"criado_em"?: string,"dados_codigo_ate"?: string | null,"dados_codigo_hash"?: string | null,"dados_codigo_tentativas"?: number,"email"?: string,"email_token_hash"?: string | null,"evento_id"?: string,"id"?: string,"ingresso_chat_hash"?: string | null,"ingresso_token_hash"?: string | null,"ingresso_versao"?: number,"nome"?: string,"origem"?: Database["public"]['Enums']["ev_origem_inscricao"],"pendente_ate"?: string | null,"posicao_espera"?: number | null,"reemissao_ate"?: string | null,"reemissao_token_hash"?: string | null,"segura_vaga"?: boolean | null,"situacao"?: Database["public"]['Enums']["ev_situacao_inscricao"],"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_inscricoes_checkin_por_fkey"
      columns: ["checkin_por"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_inscricoes_evento_id_fkey"
      columns: ["evento_id"]
isOneToOne: false
      referencedRelation: "ev_eventos"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_inscricoes_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_limites": {
                  Row: {
                    "acao": string,"chave": string,"contagem": number,"janela_inicio": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acao": string,"chave": string,"contagem"?: number,"janela_inicio": string
                  }
                  Update: {
                    "acao"?: string,"chave"?: string,"contagem"?: number,"janela_inicio"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ev_membros": {
                  Row: {
                    "criado_em": string,"id": string,"organizacao_id": string,"papel": Database["public"]['Enums']["ev_papel"],"removido_em": string | null,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "criado_em"?: string,"id"?: string,"organizacao_id": string,"papel": Database["public"]['Enums']["ev_papel"],"removido_em"?: string | null,"usuario_id": string
                  }
                  Update: {
                    "criado_em"?: string,"id"?: string,"organizacao_id"?: string,"papel"?: Database["public"]['Enums']["ev_papel"],"removido_em"?: string | null,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_membros_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_membros_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_mensagens": {
                  Row: {
                    "assunto": string,"corpo": string,"criado_em": string,"enviada_por": string,"evento_id": string,"id": string,"publico": Database["public"]['Enums']["ev_publico_mensagem"],"total_destinatarios": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assunto": string,"corpo": string,"criado_em"?: string,"enviada_por": string,"evento_id": string,"id"?: string,"publico": Database["public"]['Enums']["ev_publico_mensagem"],"total_destinatarios": number
                  }
                  Update: {
                    "assunto"?: string,"corpo"?: string,"criado_em"?: string,"enviada_por"?: string,"evento_id"?: string,"id"?: string,"publico"?: Database["public"]['Enums']["ev_publico_mensagem"],"total_destinatarios"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_mensagens_enviada_por_fkey"
      columns: ["enviada_por"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_mensagens_evento_id_fkey"
      columns: ["evento_id"]
isOneToOne: false
      referencedRelation: "ev_eventos"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_notificacoes": {
                  Row: {
                    "anexo_ics": string | null,"assunto": string,"chave_idempotencia": string,"corpo_html": string | null,"corpo_texto": string | null,"criado_em": string,"email": string,"enviada_em": string | null,"erro": string | null,"id": string,"inscricao_id": string | null,"organizacao_id": string | null,"remetente_nome": string | null,"reply_to": string | null,"situacao": Database["public"]['Enums']["ev_situacao_notificacao"],"tentativas": number,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anexo_ics"?: string | null,"assunto": string,"chave_idempotencia": string,"corpo_html"?: string | null,"corpo_texto"?: string | null,"criado_em"?: string,"email": string,"enviada_em"?: string | null,"erro"?: string | null,"id"?: string,"inscricao_id"?: string | null,"organizacao_id"?: string | null,"remetente_nome"?: string | null,"reply_to"?: string | null,"situacao"?: Database["public"]['Enums']["ev_situacao_notificacao"],"tentativas"?: number,"tipo": string
                  }
                  Update: {
                    "anexo_ics"?: string | null,"assunto"?: string,"chave_idempotencia"?: string,"corpo_html"?: string | null,"corpo_texto"?: string | null,"criado_em"?: string,"email"?: string,"enviada_em"?: string | null,"erro"?: string | null,"id"?: string,"inscricao_id"?: string | null,"organizacao_id"?: string | null,"remetente_nome"?: string | null,"reply_to"?: string | null,"situacao"?: Database["public"]['Enums']["ev_situacao_notificacao"],"tentativas"?: number,"tipo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_notificacoes_inscricao_fk"
      columns: ["inscricao_id"]
isOneToOne: false
      referencedRelation: "ev_inscricoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_notificacoes_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_oauth_clientes": {
                  Row: {
                    "buscado_em": string | null,"cache_ate": string | null,"client_id": string,"criado_em": string,"id": string,"nome": string,"redirect_uris": (string)[],"tipo": Database["public"]['Enums']["ev_tipo_cliente"]
                  }
                  ComputedFields: never
                  Insert: {
                    "buscado_em"?: string | null,"cache_ate"?: string | null,"client_id": string,"criado_em"?: string,"id"?: string,"nome": string,"redirect_uris": (string)[],"tipo": Database["public"]['Enums']["ev_tipo_cliente"]
                  }
                  Update: {
                    "buscado_em"?: string | null,"cache_ate"?: string | null,"client_id"?: string,"criado_em"?: string,"id"?: string,"nome"?: string,"redirect_uris"?: (string)[],"tipo"?: Database["public"]['Enums']["ev_tipo_cliente"]
                  }
                  Relationships: [
                    
                  ]
                },"ev_oauth_codigos": {
                  Row: {
                    "cliente_id": string,"code_challenge": string,"codigo_hash": string,"credencial_id": string | null,"criado_em": string,"escopos": (string)[],"expira_em": string,"organizacao_id": string | null,"redirect_uri": string,"usado_em": string | null,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cliente_id": string,"code_challenge": string,"codigo_hash": string,"credencial_id"?: string | null,"criado_em"?: string,"escopos": (string)[],"expira_em": string,"organizacao_id"?: string | null,"redirect_uri": string,"usado_em"?: string | null,"usuario_id": string
                  }
                  Update: {
                    "cliente_id"?: string,"code_challenge"?: string,"codigo_hash"?: string,"credencial_id"?: string | null,"criado_em"?: string,"escopos"?: (string)[],"expira_em"?: string,"organizacao_id"?: string | null,"redirect_uri"?: string,"usado_em"?: string | null,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_oauth_codigos_cliente_id_fkey"
      columns: ["cliente_id"]
isOneToOne: false
      referencedRelation: "ev_oauth_clientes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_oauth_codigos_credencial_id_fkey"
      columns: ["credencial_id"]
isOneToOne: false
      referencedRelation: "ev_credenciais"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_oauth_codigos_organizacao_id_fkey"
      columns: ["organizacao_id"]
isOneToOne: false
      referencedRelation: "ev_organizacoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_oauth_codigos_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_organizacoes": {
                  Row: {
                    "atualizado_em": string,"criada_por": string,"criado_em": string,"descricao": string | null,"email_contato": string,"excluida_em": string | null,"id": string,"nome": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"criada_por": string,"criado_em"?: string,"descricao"?: string | null,"email_contato": string,"excluida_em"?: string | null,"id"?: string,"nome": string,"slug": string
                  }
                  Update: {
                    "atualizado_em"?: string,"criada_por"?: string,"criado_em"?: string,"descricao"?: string | null,"email_contato"?: string,"excluida_em"?: string | null,"id"?: string,"nome"?: string,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_organizacoes_criada_por_fkey"
      columns: ["criada_por"]
isOneToOne: false
      referencedRelation: "ev_usuarios"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_perguntas": {
                  Row: {
                    "arquivada_em": string | null,"evento_id": string,"id": string,"obrigatoria": boolean,"opcoes": (string)[] | null,"ordem": number,"texto": string,"tipo": Database["public"]['Enums']["ev_tipo_pergunta"]
                  }
                  ComputedFields: never
                  Insert: {
                    "arquivada_em"?: string | null,"evento_id": string,"id"?: string,"obrigatoria"?: boolean,"opcoes"?: (string)[] | null,"ordem": number,"texto": string,"tipo": Database["public"]['Enums']["ev_tipo_pergunta"]
                  }
                  Update: {
                    "arquivada_em"?: string | null,"evento_id"?: string,"id"?: string,"obrigatoria"?: boolean,"opcoes"?: (string)[] | null,"ordem"?: number,"texto"?: string,"tipo"?: Database["public"]['Enums']["ev_tipo_pergunta"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_perguntas_evento_id_fkey"
      columns: ["evento_id"]
isOneToOne: false
      referencedRelation: "ev_eventos"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_respostas": {
                  Row: {
                    "inscricao_id": string,"pergunta_id": string,"valor": string
                  }
                  ComputedFields: never
                  Insert: {
                    "inscricao_id": string,"pergunta_id": string,"valor": string
                  }
                  Update: {
                    "inscricao_id"?: string,"pergunta_id"?: string,"valor"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ev_respostas_inscricao_id_fkey"
      columns: ["inscricao_id"]
isOneToOne: false
      referencedRelation: "ev_inscricoes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ev_respostas_pergunta_id_fkey"
      columns: ["pergunta_id"]
isOneToOne: false
      referencedRelation: "ev_perguntas"
      referencedColumns: ["id"]
    }
                  ]
                },"ev_trilha": {
                  Row: {
                    "ator_tipo": string,"ator_usuario_id": string | null,"criado_em": string,"dados": NonNullable<Json>,"evento_id": string | null,"id": number,"inscricao_id": string | null,"organizacao_id": string | null,"origem": string,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ator_tipo": string,"ator_usuario_id"?: string | null,"criado_em"?: string,"dados"?: NonNullable<Json>,"evento_id"?: string | null,"id"?: never,"inscricao_id"?: string | null,"organizacao_id"?: string | null,"origem": string,"tipo": string
                  }
                  Update: {
                    "ator_tipo"?: string,"ator_usuario_id"?: string | null,"criado_em"?: string,"dados"?: NonNullable<Json>,"evento_id"?: string | null,"id"?: never,"inscricao_id"?: string | null,"organizacao_id"?: string | null,"origem"?: string,"tipo"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ev_usuarios": {
                  Row: {
                    "atualizado_em": string,"criado_em": string,"email": string,"google_sub": string,"id": string,"nome": string,"suspenso_em": string | null,"termos_aceitos_em": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"criado_em"?: string,"email": string,"google_sub": string,"id"?: string,"nome": string,"suspenso_em"?: string | null,"termos_aceitos_em"?: string | null
                  }
                  Update: {
                    "atualizado_em"?: string,"criado_em"?: string,"email"?: string,"google_sub"?: string,"id"?: string,"nome"?: string,"suspenso_em"?: string | null,"termos_aceitos_em"?: string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "ev_fn_aceita_convite":
{ Args: { "p_token_hash": string,"p_usuario": string }; Returns: string
                           },
"ev_fn_adicionar_inscrito":
{ Args: { "p_email": string,"p_evento": string,"p_nome": string,"p_organizacao": string,"p_respostas": Json,"p_trilha_origem": string,"p_usuario": string }; Returns: {
              "inscricao_id": string,"nova": boolean,"posicao": number,"situacao": string,"token": string
            }[]
                           },
"ev_fn_anonimiza_inscricoes":
{ Args: { "p_ids": (string)[] }; Returns: number
                           },
"ev_fn_cancela_convite":
{ Args: { "p_convite": string,"p_organizacao": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_cancelar_evento":
{ Args: { "p_evento": string,"p_motivo": string,"p_organizacao": string,"p_trilha_origem": string,"p_usuario": string }; Returns: Json
                           },
"ev_fn_cancelar_inscricao":
{ Args: { "p_inscricao": string,"p_por": string,"p_trilha_origem": string,"p_usuario": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_cancelar_por_ingresso":
{ Args: { "p_token_hash": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_checkin":
{ Args: { "p_evento": string,"p_inscricao": string,"p_origem": string,"p_token_hash": string,"p_usuario": string }; Returns: {
              "checkin_em": string,"checkin_por": string,"inscricao_id": string,"nome": string,"resultado": string,"situacao": string
            }[]
                           },
"ev_fn_confere_codigo_dados":
{ Args: { "p_codigo_hash": string,"p_token_hash": string }; Returns: string
                           },
"ev_fn_confirmar_email":
{ Args: { "p_token_hash": string }; Returns: {
              "evento_id": string,"inscricao_id": string,"posicao": number,"resultado": string,"token": string
            }[]
                           },
"ev_fn_consome_acao_pendente":
{ Args: { "p_token_hash": string,"p_usuario": string }; Returns: {
              "acao": string,"organizacao_id": string,"parametros": Json
            }[]
                           },
"ev_fn_conta_limite":
{ Args: { "p_acao": string,"p_chave": string,"p_janela_s": number,"p_max": number }; Returns: boolean
                           },
"ev_fn_convida_membro":
{ Args: { "p_email": string,"p_max_pendentes": number,"p_organizacao": string,"p_papel": Database["public"]['Enums']["ev_papel"],"p_token_hash": string,"p_usuario": string,"p_validade_s": number }; Returns: string
                           },
"ev_fn_cria_acao_pendente":
{ Args: { "p_acao": string,"p_organizacao": string,"p_parametros": Json,"p_resumo": string,"p_token_hash": string,"p_usuario": string }; Returns: string
                           },
"ev_fn_cria_codigo_oauth":
{ Args: { "p_cliente": string,"p_code_challenge": string,"p_codigo_hash": string,"p_escopos": (string)[],"p_organizacao": string,"p_redirect_uri": string,"p_usuario": string,"p_validade_s": number }; Returns: undefined
                           },
"ev_fn_cria_organizacao":
{ Args: { "p_email_contato": string,"p_limite": number,"p_nome": string,"p_slug": string,"p_usuario": string }; Returns: string
                           },
"ev_fn_desfazer_checkin":
{ Args: { "p_inscricao": string,"p_origem": string,"p_usuario": string }; Returns: string
                           },
"ev_fn_despublica_evento":
{ Args: { "p_evento": string,"p_organizacao": string,"p_origem": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_edita_organizacao":
{ Args: { "p_descricao": string,"p_email_contato": string,"p_nome": string,"p_organizacao": string,"p_origem": string,"p_slug": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_entra_usuario":
{ Args: { "p_email": string,"p_google_sub": string,"p_nome": string }; Returns: Json
                           },
"ev_fn_excluir_dados_titular":
{ Args: { "p_email": string,"p_trilha_origem": string,"p_usuario": string }; Returns: Json
                           },
"ev_fn_excluir_organizacao":
{ Args: { "p_organizacao": string,"p_trilha_origem": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_exige_administrador":
{ Args: { "p_organizacao": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_exige_organizador":
{ Args: { "p_organizacao": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_exige_porta":
{ Args: { "p_evento": string,"p_usuario": string }; Returns: {
              "atualizado_em": string,
"busca": unknown,
"cancelado_em": string | null,
"capacidade": number,
"cidade": string | null,
"criado_em": string,
"criado_por": string,
"descricao": string,
"endereco": string | null,
"fim_em": string,
"formato": Database["public"]['Enums']["ev_formato"],
"fuso": string,
"id": string,
"inicio_em": string,
"inscricoes_abrem_em": string | null,
"inscricoes_fecham_em": string | null,
"link_online": string | null,
"lista_espera_ativa": boolean,
"local_nome": string | null,
"motivo_cancelamento": string | null,
"organizacao_id": string,
"publicado_em": string | null,
"situacao": Database["public"]['Enums']["ev_situacao_evento"],
"slug": string,
"titulo": string,
"uf": string | null,
"visibilidade": Database["public"]['Enums']["ev_visibilidade"]
            }
                          SetofOptions: {
        from: "*"
        to: "ev_eventos"
        isOneToOne: true
        isSetofReturn: false
      } },
"ev_fn_expirar_pendentes":
{ Args: { "p_evento": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_expirar_pendentes_todas":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ev_fn_faxina":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ev_fn_ingresso_chat":
{ Args: { "p_inscricao": string }; Returns: string
                           },
"ev_fn_inscrever":
{ Args: { "p_email": string,"p_email_token_hash": string,"p_evento": string,"p_nome": string,"p_origem": string,"p_respostas": Json,"p_trilha_origem": string,"p_usuario": string }; Returns: {
              "inscricao_id": string,"nova": boolean,"posicao": number,"situacao": string,"token": string
            }[]
                           },
"ev_fn_muda_papel":
{ Args: { "p_membro": string,"p_organizacao": string,"p_papel": Database["public"]['Enums']["ev_papel"],"p_usuario": string }; Returns: undefined
                           },
"ev_fn_novo_ingresso":
{ Args: { "p_inscricao": string }; Returns: {
              "tipo": string,"token": string
            }[]
                           },
"ev_fn_novo_token":
{ Args: Record<PropertyKey, never>; Returns: Record<string, unknown>
                           },
"ev_fn_ocupadas":
{ Args: { "p_evento": string }; Returns: number
                           },
"ev_fn_pede_codigo_dados":
{ Args: { "p_codigo_hash": string,"p_token_hash": string }; Returns: {
              "email": string,"inscricao_id": string
            }[]
                           },
"ev_fn_pede_reemissao":
{ Args: { "p_inscricao": string,"p_token_hash": string }; Returns: boolean
                           },
"ev_fn_preenche_vagas":
{ Args: { "p_evento": string,"p_organizacao": string,"p_trilha_origem": string,"p_usuario": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_promove_espera":
{ Args: { "p_evento": string,"p_trilha_origem": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_publica_evento":
{ Args: { "p_evento": string,"p_organizacao": string,"p_origem": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_reemite_ingresso":
{ Args: { "p_token_hash": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_registra_mensagem":
{ Args: { "p_assunto": string,"p_corpo": string,"p_evento": string,"p_organizacao": string,"p_publico": string,"p_trilha_origem": string,"p_usuario": string }; Returns: Json
                           },
"ev_fn_registra_trilha":
{ Args: { "p_ator_tipo": string,"p_ator_usuario": string,"p_dados"?: Json,"p_evento": string,"p_inscricao": string,"p_organizacao": string,"p_origem": string,"p_tipo": string }; Returns: number
                           },
"ev_fn_registra_ui_cliente":
{ Args: { "p_credencial": string,"p_ui": string }; Returns: undefined
                           },
"ev_fn_remove_membro":
{ Args: { "p_membro": string,"p_organizacao": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_remover_inscrito":
{ Args: { "p_inscricao": string,"p_organizacao": string,"p_trilha_origem": string,"p_usuario": string }; Returns: {
              "inscricao_id": string,"token": string
            }[]
                           },
"ev_fn_resumo_eventos":
{ Args: { "p_organizacao": string }; Returns: {
              "checkins": number,"confirmadas": number,"espera": number,"evento_id": string,"ocupadas": number,"pendentes": number
            }[]
                           },
"ev_fn_revoga_credencial":
{ Args: { "p_credencial": string,"p_usuario": string }; Returns: undefined
                           },
"ev_fn_salva_evento":
{ Args: { "p_dados": Json,"p_evento": string,"p_organizacao": string,"p_origem": string,"p_perguntas": Json,"p_usuario": string }; Returns: string
                           },
"ev_fn_sem_acento":
{ Args: { "p": string }; Returns: string
                           },
"ev_fn_tamanho_banco":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ev_fn_troca_codigo_oauth":
{ Args: { "p_challenge_do_verifier": string,"p_cliente": string,"p_codigo_hash": string,"p_redirect_uri": string,"p_token_hash": string,"p_token_prefixo": string }; Returns: string
                           },
"ev_fn_vincula_inscricoes":
{ Args: { "p_usuario": string }; Returns: number
                           }
          }
          Enums: {
            "ev_cancelada_por": "participante"|"organizacao"|"evento_cancelado","ev_formato": "presencial"|"online","ev_origem_inscricao": "agente"|"pagina"|"equipe","ev_papel": "administrador"|"organizador"|"recepcao","ev_publico_mensagem": "todos"|"confirmados"|"lista_espera"|"presentes"|"ausentes","ev_situacao_evento": "rascunho"|"publicado"|"cancelado"|"encerrado","ev_situacao_inscricao": "pendente_email"|"confirmada"|"lista_espera"|"cancelada"|"expirada","ev_situacao_notificacao": "pendente"|"enviada"|"falhou","ev_tipo_cliente": "dcr"|"cimd","ev_tipo_pergunta": "texto_curto"|"escolha_unica"|"sim_nao","ev_visibilidade": "publico"|"nao_listado"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "ev_cancelada_por": ["participante", "organizacao", "evento_cancelado"],"ev_formato": ["presencial", "online"],"ev_origem_inscricao": ["agente", "pagina", "equipe"],"ev_papel": ["administrador", "organizador", "recepcao"],"ev_publico_mensagem": ["todos", "confirmados", "lista_espera", "presentes", "ausentes"],"ev_situacao_evento": ["rascunho", "publicado", "cancelado", "encerrado"],"ev_situacao_inscricao": ["pendente_email", "confirmada", "lista_espera", "cancelada", "expirada"],"ev_situacao_notificacao": ["pendente", "enviada", "falhou"],"ev_tipo_cliente": ["dcr", "cimd"],"ev_tipo_pergunta": ["texto_curto", "escolha_unica", "sim_nao"],"ev_visibilidade": ["publico", "nao_listado"]
          }
        }
} as const
