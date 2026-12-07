// Gerado por `npm run db:types` (supabase gen types). Não editar à mão.
import "server-only";


export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ev_convites": {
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
            "ev_fn_cria_organizacao":
{ Args: { "p_email_contato": string,"p_limite": number,"p_nome": string,"p_slug": string,"p_usuario": string }; Returns: string
                           },
"ev_fn_entra_usuario":
{ Args: { "p_email": string,"p_google_sub": string,"p_nome": string }; Returns: Json
                           },
"ev_fn_registra_trilha":
{ Args: { "p_ator_tipo": string,"p_ator_usuario": string,"p_dados"?: Json,"p_evento": string,"p_inscricao": string,"p_organizacao": string,"p_origem": string,"p_tipo": string }; Returns: number
                           }
          }
          Enums: {
            "ev_papel": "administrador"|"organizador"|"recepcao"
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
            "ev_papel": ["administrador", "organizador", "recepcao"]
          }
        }
} as const
