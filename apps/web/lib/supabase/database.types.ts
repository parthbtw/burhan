// Generated from the burhan-hackathon Supabase project (public schema) on 10 Nov 2026.
// Regenerate after a migration; do not edit by hand.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      alerts: {
        Row: {
          ai_generated: boolean;
          approved_by: string | null;
          body_ar: string;
          body_en: string;
          case_id: string | null;
          created_at: string;
          emirate: string | null;
          id: string;
          is_demo: boolean;
          published_at: string | null;
          row_seq: number;
          service: string | null;
          status: string;
          title_ar: string;
          title_en: string;
        };
        Insert: {
          ai_generated?: boolean;
          approved_by?: string | null;
          body_ar: string;
          body_en: string;
          case_id?: string | null;
          created_at?: string;
          emirate?: string | null;
          id: string;
          is_demo?: boolean;
          published_at?: string | null;
          row_seq?: never;
          service?: string | null;
          status: string;
          title_ar: string;
          title_en: string;
        };
        Update: {
          ai_generated?: boolean;
          approved_by?: string | null;
          body_ar?: string;
          body_en?: string;
          case_id?: string | null;
          created_at?: string;
          emirate?: string | null;
          id?: string;
          is_demo?: boolean;
          published_at?: string | null;
          row_seq?: never;
          service?: string | null;
          status?: string;
          title_ar?: string;
          title_en?: string;
        };
        Relationships: [
          {
            foreignKeyName: "alerts_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
        ];
      };
      app_changes: {
        Row: {
          changed_at: string;
          id: number;
          scope: string;
          version: number;
        };
        Insert: {
          changed_at?: string;
          id?: number;
          scope?: string;
          version?: number;
        };
        Update: {
          changed_at?: string;
          id?: number;
          scope?: string;
          version?: number;
        };
        Relationships: [];
      };
      audit_log: {
        Row: {
          action: string;
          actor: string;
          created_at: string;
          details: Json;
          id: string;
          is_demo: boolean;
          object_id: string;
          object_type: string;
          row_seq: number;
        };
        Insert: {
          action: string;
          actor: string;
          created_at?: string;
          details?: Json;
          id: string;
          is_demo?: boolean;
          object_id: string;
          object_type: string;
          row_seq?: never;
        };
        Update: {
          action?: string;
          actor?: string;
          created_at?: string;
          details?: Json;
          id?: string;
          is_demo?: boolean;
          object_id?: string;
          object_type?: string;
          row_seq?: never;
        };
        Relationships: [];
      };
      case_events: {
        Row: {
          actor_name: string;
          actor_role: string;
          case_id: string;
          created_at: string;
          event_type: string;
          from_status: Database["public"]["Enums"]["case_status"] | null;
          id: string;
          is_demo: boolean;
          note: string | null;
          row_seq: number;
          to_status: Database["public"]["Enums"]["case_status"] | null;
        };
        Insert: {
          actor_name: string;
          actor_role: string;
          case_id: string;
          created_at?: string;
          event_type: string;
          from_status?: Database["public"]["Enums"]["case_status"] | null;
          id: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          to_status?: Database["public"]["Enums"]["case_status"] | null;
        };
        Update: {
          actor_name?: string;
          actor_role?: string;
          case_id?: string;
          created_at?: string;
          event_type?: string;
          from_status?: Database["public"]["Enums"]["case_status"] | null;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          to_status?: Database["public"]["Enums"]["case_status"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "case_events_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
        ];
      };
      case_indicators: {
        Row: {
          case_id: string;
          indicator_id: string;
          is_demo: boolean;
          role: string;
          row_seq: number;
        };
        Insert: {
          case_id: string;
          indicator_id: string;
          is_demo?: boolean;
          role: string;
          row_seq?: never;
        };
        Update: {
          case_id?: string;
          indicator_id?: string;
          is_demo?: boolean;
          role?: string;
          row_seq?: never;
        };
        Relationships: [
          {
            foreignKeyName: "case_indicators_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "case_indicators_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
        ];
      };
      cases: {
        Row: {
          action_started_at: string | null;
          closed_at: string | null;
          created_at: string;
          first_live_at: string | null;
          first_seen_at: string | null;
          id: string;
          identified_at: string | null;
          impersonated_entity_id: string | null;
          is_demo: boolean;
          neutralized_at: string | null;
          owner_name: string | null;
          ref: string;
          risk_score: number | null;
          row_seq: number;
          seed_report_count: number;
          severity: Database["public"]["Enums"]["severity"];
          sla_due_at: string | null;
          status: Database["public"]["Enums"]["case_status"];
          summary: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          action_started_at?: string | null;
          closed_at?: string | null;
          created_at?: string;
          first_live_at?: string | null;
          first_seen_at?: string | null;
          id: string;
          identified_at?: string | null;
          impersonated_entity_id?: string | null;
          is_demo?: boolean;
          neutralized_at?: string | null;
          owner_name?: string | null;
          ref: string;
          risk_score?: number | null;
          row_seq?: never;
          seed_report_count?: number;
          severity: Database["public"]["Enums"]["severity"];
          sla_due_at?: string | null;
          status?: Database["public"]["Enums"]["case_status"];
          summary?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          action_started_at?: string | null;
          closed_at?: string | null;
          created_at?: string;
          first_live_at?: string | null;
          first_seen_at?: string | null;
          id?: string;
          identified_at?: string | null;
          impersonated_entity_id?: string | null;
          is_demo?: boolean;
          neutralized_at?: string | null;
          owner_name?: string | null;
          ref?: string;
          risk_score?: number | null;
          row_seq?: never;
          seed_report_count?: number;
          severity?: Database["public"]["Enums"]["severity"];
          sla_due_at?: string | null;
          status?: Database["public"]["Enums"]["case_status"];
          summary?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cases_impersonated_entity_id_fkey";
            columns: ["impersonated_entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
        ];
      };
      check_feedback: {
        Row: {
          check_id: string;
          choice: string;
          created_at: string;
          id: string;
          is_demo: boolean;
          note: string | null;
          row_seq: number;
          text: string | null;
          verdict: Database["public"]["Enums"]["verdict"];
        };
        Insert: {
          check_id: string;
          choice: string;
          created_at?: string;
          id: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          text?: string | null;
          verdict: Database["public"]["Enums"]["verdict"];
        };
        Update: {
          check_id?: string;
          choice?: string;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          text?: string | null;
          verdict?: Database["public"]["Enums"]["verdict"];
        };
        Relationships: [];
      };
      checks: {
        Row: {
          created_at: string;
          id: string;
          indicator_hashes: string[];
          input_type: Database["public"]["Enums"]["input_type"];
          is_demo: boolean;
          language: string;
          risk_score: number;
          row_seq: number;
          verdict: Database["public"]["Enums"]["verdict"];
        };
        Insert: {
          created_at?: string;
          id: string;
          indicator_hashes?: string[];
          input_type: Database["public"]["Enums"]["input_type"];
          is_demo?: boolean;
          language: string;
          risk_score: number;
          row_seq?: never;
          verdict: Database["public"]["Enums"]["verdict"];
        };
        Update: {
          created_at?: string;
          id?: string;
          indicator_hashes?: string[];
          input_type?: Database["public"]["Enums"]["input_type"];
          is_demo?: boolean;
          language?: string;
          risk_score?: number;
          row_seq?: never;
          verdict?: Database["public"]["Enums"]["verdict"];
        };
        Relationships: [];
      };
      custody_events: {
        Row: {
          action: string;
          actor: string;
          created_at: string;
          evidence_pack_id: string;
          id: string;
          is_demo: boolean;
          note: string | null;
          row_seq: number;
          sha256: string;
        };
        Insert: {
          action: string;
          actor: string;
          created_at?: string;
          evidence_pack_id: string;
          id: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          sha256: string;
        };
        Update: {
          action?: string;
          actor?: string;
          created_at?: string;
          evidence_pack_id?: string;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          row_seq?: never;
          sha256?: string;
        };
        Relationships: [
          {
            foreignKeyName: "custody_events_evidence_pack_id_fkey";
            columns: ["evidence_pack_id"];
            isOneToOne: false;
            referencedRelation: "evidence_packs";
            referencedColumns: ["id"];
          },
        ];
      };
      demo_state: {
        Row: {
          id: number;
          revision: number;
          seeded_at: string;
        };
        Insert: {
          id?: number;
          revision?: number;
          seeded_at?: string;
        };
        Update: {
          id?: number;
          revision?: number;
          seeded_at?: string;
        };
        Relationships: [];
      };
      demo_users: {
        Row: {
          created_at: string;
          display_name: string;
          entity_id: string | null;
          id: string;
          initials: string;
          is_demo: boolean;
          partner_id: string | null;
          role: Database["public"]["Enums"]["demo_role"];
          row_seq: number;
          title: string;
        };
        Insert: {
          created_at?: string;
          display_name: string;
          entity_id?: string | null;
          id: string;
          initials: string;
          is_demo?: boolean;
          partner_id?: string | null;
          role: Database["public"]["Enums"]["demo_role"];
          row_seq?: never;
          title: string;
        };
        Update: {
          created_at?: string;
          display_name?: string;
          entity_id?: string | null;
          id?: string;
          initials?: string;
          is_demo?: boolean;
          partner_id?: string | null;
          role?: Database["public"]["Enums"]["demo_role"];
          row_seq?: never;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "demo_users_entity_id_fkey";
            columns: ["entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "demo_users_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
      entities: {
        Row: {
          aliases: string[];
          created_at: string;
          emirate: string | null;
          entity_type: string;
          id: string;
          is_demo: boolean;
          is_pilot: boolean;
          name_ar: string;
          name_en: string;
          row_seq: number;
          seal_adopted: boolean;
          short_name_ar: string;
          short_name_en: string;
          slug: string;
          source_url: string | null;
          updated_at: string;
          verified_at: string | null;
          website_url: string | null;
        };
        Insert: {
          aliases?: string[];
          created_at?: string;
          emirate?: string | null;
          entity_type: string;
          id: string;
          is_demo?: boolean;
          is_pilot?: boolean;
          name_ar: string;
          name_en: string;
          row_seq?: never;
          seal_adopted?: boolean;
          short_name_ar: string;
          short_name_en: string;
          slug: string;
          source_url?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          website_url?: string | null;
        };
        Update: {
          aliases?: string[];
          created_at?: string;
          emirate?: string | null;
          entity_type?: string;
          id?: string;
          is_demo?: boolean;
          is_pilot?: boolean;
          name_ar?: string;
          name_en?: string;
          row_seq?: never;
          seal_adopted?: boolean;
          short_name_ar?: string;
          short_name_en?: string;
          slug?: string;
          source_url?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          website_url?: string | null;
        };
        Relationships: [];
      };
      evidence_packs: {
        Row: {
          case_id: string;
          content: Json;
          created_at: string;
          created_by: string;
          id: string;
          is_demo: boolean;
          row_seq: number;
          sha256: string;
          version: number;
        };
        Insert: {
          case_id: string;
          content: Json;
          created_at?: string;
          created_by: string;
          id: string;
          is_demo?: boolean;
          row_seq?: never;
          sha256: string;
          version: number;
        };
        Update: {
          case_id?: string;
          content?: Json;
          created_at?: string;
          created_by?: string;
          id?: string;
          is_demo?: boolean;
          row_seq?: never;
          sha256?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "evidence_packs_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
        ];
      };
      indicator_links: {
        Row: {
          created_at: string;
          evidence: Json;
          id: string;
          is_demo: boolean;
          relation: Database["public"]["Enums"]["link_relation"];
          row_seq: number;
          source_id: string;
          target_id: string;
        };
        Insert: {
          created_at?: string;
          evidence?: Json;
          id: string;
          is_demo?: boolean;
          relation: Database["public"]["Enums"]["link_relation"];
          row_seq?: never;
          source_id: string;
          target_id: string;
        };
        Update: {
          created_at?: string;
          evidence?: Json;
          id?: string;
          is_demo?: boolean;
          relation?: Database["public"]["Enums"]["link_relation"];
          row_seq?: never;
          source_id?: string;
          target_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "indicator_links_source_id_fkey";
            columns: ["source_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "indicator_links_target_id_fkey";
            columns: ["target_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
        ];
      };
      indicators: {
        Row: {
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          display_value: string;
          first_live_at: string | null;
          first_seen_at: string | null;
          id: string;
          is_demo: boolean;
          last_seen_at: string | null;
          metadata: Json;
          neutralized_at: string | null;
          risk_score: number | null;
          row_seq: number;
          status: Database["public"]["Enums"]["indicator_status"];
          type: Database["public"]["Enums"]["indicator_type"];
          updated_at: string;
          value: string;
        };
        Insert: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          display_value: string;
          first_live_at?: string | null;
          first_seen_at?: string | null;
          id: string;
          is_demo?: boolean;
          last_seen_at?: string | null;
          metadata?: Json;
          neutralized_at?: string | null;
          risk_score?: number | null;
          row_seq?: never;
          status?: Database["public"]["Enums"]["indicator_status"];
          type: Database["public"]["Enums"]["indicator_type"];
          updated_at?: string;
          value: string;
        };
        Update: {
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          display_value?: string;
          first_live_at?: string | null;
          first_seen_at?: string | null;
          id?: string;
          is_demo?: boolean;
          last_seen_at?: string | null;
          metadata?: Json;
          neutralized_at?: string | null;
          risk_score?: number | null;
          row_seq?: never;
          status?: Database["public"]["Enums"]["indicator_status"];
          type?: Database["public"]["Enums"]["indicator_type"];
          updated_at?: string;
          value?: string;
        };
        Relationships: [];
      };
      investigation_events: {
        Row: {
          created_at: string;
          event: Json;
          event_type: string | null;
          investigation_id: string;
          is_demo: boolean;
          position: number;
          row_seq: number;
        };
        Insert: {
          created_at?: string;
          event: Json;
          event_type?: string | null;
          investigation_id: string;
          is_demo?: boolean;
          position: number;
          row_seq?: never;
        };
        Update: {
          created_at?: string;
          event?: Json;
          event_type?: string | null;
          investigation_id?: string;
          is_demo?: boolean;
          position?: number;
          row_seq?: never;
        };
        Relationships: [
          {
            foreignKeyName: "investigation_events_investigation_id_fkey";
            columns: ["investigation_id"];
            isOneToOne: false;
            referencedRelation: "investigations";
            referencedColumns: ["id"];
          },
        ];
      };
      investigation_steps: {
        Row: {
          duration_ms: number | null;
          id: string;
          input: Json | null;
          investigation_id: string;
          is_demo: boolean;
          narration_ar: string | null;
          narration_en: string | null;
          output: Json | null;
          row_seq: number;
          started_at: string;
          status: string | null;
          step_no: number;
          tool: string;
        };
        Insert: {
          duration_ms?: number | null;
          id: string;
          input?: Json | null;
          investigation_id: string;
          is_demo?: boolean;
          narration_ar?: string | null;
          narration_en?: string | null;
          output?: Json | null;
          row_seq?: never;
          started_at?: string;
          status?: string | null;
          step_no: number;
          tool: string;
        };
        Update: {
          duration_ms?: number | null;
          id?: string;
          input?: Json | null;
          investigation_id?: string;
          is_demo?: boolean;
          narration_ar?: string | null;
          narration_en?: string | null;
          output?: Json | null;
          row_seq?: never;
          started_at?: string;
          status?: string | null;
          step_no?: number;
          tool?: string;
        };
        Relationships: [
          {
            foreignKeyName: "investigation_steps_investigation_id_fkey";
            columns: ["investigation_id"];
            isOneToOne: false;
            referencedRelation: "investigations";
            referencedColumns: ["id"];
          },
        ];
      };
      investigations: {
        Row: {
          case_id: string | null;
          completed_at: string | null;
          confidence: number | null;
          findings_applied_at: string | null;
          id: string;
          is_demo: boolean;
          mode: string;
          model: string | null;
          replay_source: string | null;
          report: Json | null;
          row_seq: number;
          started_at: string;
          status: string;
          summary_ar: string | null;
          summary_en: string | null;
          target: string;
          verdict_suggestion: string | null;
        };
        Insert: {
          case_id?: string | null;
          completed_at?: string | null;
          confidence?: number | null;
          findings_applied_at?: string | null;
          id: string;
          is_demo?: boolean;
          mode: string;
          model?: string | null;
          replay_source?: string | null;
          report?: Json | null;
          row_seq?: never;
          started_at?: string;
          status: string;
          summary_ar?: string | null;
          summary_en?: string | null;
          target: string;
          verdict_suggestion?: string | null;
        };
        Update: {
          case_id?: string | null;
          completed_at?: string | null;
          confidence?: number | null;
          findings_applied_at?: string | null;
          id?: string;
          is_demo?: boolean;
          mode?: string;
          model?: string | null;
          replay_source?: string | null;
          report?: Json | null;
          row_seq?: never;
          started_at?: string;
          status?: string;
          summary_ar?: string | null;
          summary_en?: string | null;
          target?: string;
          verdict_suggestion?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "investigations_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
        ];
      };
      kpi_baselines: {
        Row: {
          is_demo: boolean;
          label: string;
          metric: string;
          row_seq: number;
          source_note: string;
          value_hours: number;
        };
        Insert: {
          is_demo?: boolean;
          label: string;
          metric: string;
          row_seq?: never;
          source_note: string;
          value_hours: number;
        };
        Update: {
          is_demo?: boolean;
          label?: string;
          metric?: string;
          row_seq?: never;
          source_note?: string;
          value_hours?: number;
        };
        Relationships: [];
      };
      lookalike_domains: {
        Row: {
          candidate: string;
          cert_first_seen_at: string | null;
          defensive_flag: boolean;
          entity_id: string;
          first_detected_at: string;
          fuzzer: string;
          has_cert: boolean;
          has_dns: boolean;
          has_mx: boolean;
          has_website: boolean;
          id: string;
          is_demo: boolean;
          last_checked_at: string | null;
          official_domain: string;
          page_title: string | null;
          registered: boolean;
          registered_at: string | null;
          registrar: string | null;
          risk: Database["public"]["Enums"]["lookalike_risk"];
          row_seq: number;
          similarity: number;
          status_history: Json;
        };
        Insert: {
          candidate: string;
          cert_first_seen_at?: string | null;
          defensive_flag?: boolean;
          entity_id: string;
          first_detected_at?: string;
          fuzzer: string;
          has_cert?: boolean;
          has_dns?: boolean;
          has_mx?: boolean;
          has_website?: boolean;
          id: string;
          is_demo?: boolean;
          last_checked_at?: string | null;
          official_domain: string;
          page_title?: string | null;
          registered?: boolean;
          registered_at?: string | null;
          registrar?: string | null;
          risk: Database["public"]["Enums"]["lookalike_risk"];
          row_seq?: never;
          similarity: number;
          status_history?: Json;
        };
        Update: {
          candidate?: string;
          cert_first_seen_at?: string | null;
          defensive_flag?: boolean;
          entity_id?: string;
          first_detected_at?: string;
          fuzzer?: string;
          has_cert?: boolean;
          has_dns?: boolean;
          has_mx?: boolean;
          has_website?: boolean;
          id?: string;
          is_demo?: boolean;
          last_checked_at?: string | null;
          official_domain?: string;
          page_title?: string | null;
          registered?: boolean;
          registered_at?: string | null;
          registrar?: string | null;
          risk?: Database["public"]["Enums"]["lookalike_risk"];
          row_seq?: never;
          similarity?: number;
          status_history?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "lookalike_domains_entity_id_fkey";
            columns: ["entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
        ];
      };
      official_channels: {
        Row: {
          channel_type: Database["public"]["Enums"]["channel_type"];
          created_at: string;
          delegated_to: string | null;
          display_value: string;
          entity_id: string;
          id: string;
          is_demo: boolean;
          is_placeholder: boolean;
          label_ar: string | null;
          label_en: string | null;
          notes: string | null;
          owner_name: string | null;
          owner_role: string | null;
          platform: string | null;
          renewal_due_at: string | null;
          row_seq: number;
          source_url: string | null;
          status: Database["public"]["Enums"]["channel_status"];
          updated_at: string;
          value: string;
          verified_at: string | null;
        };
        Insert: {
          channel_type: Database["public"]["Enums"]["channel_type"];
          created_at?: string;
          delegated_to?: string | null;
          display_value: string;
          entity_id: string;
          id: string;
          is_demo?: boolean;
          is_placeholder?: boolean;
          label_ar?: string | null;
          label_en?: string | null;
          notes?: string | null;
          owner_name?: string | null;
          owner_role?: string | null;
          platform?: string | null;
          renewal_due_at?: string | null;
          row_seq?: never;
          source_url?: string | null;
          status?: Database["public"]["Enums"]["channel_status"];
          updated_at?: string;
          value: string;
          verified_at?: string | null;
        };
        Update: {
          channel_type?: Database["public"]["Enums"]["channel_type"];
          created_at?: string;
          delegated_to?: string | null;
          display_value?: string;
          entity_id?: string;
          id?: string;
          is_demo?: boolean;
          is_placeholder?: boolean;
          label_ar?: string | null;
          label_en?: string | null;
          notes?: string | null;
          owner_name?: string | null;
          owner_role?: string | null;
          platform?: string | null;
          renewal_due_at?: string | null;
          row_seq?: never;
          source_url?: string | null;
          status?: Database["public"]["Enums"]["channel_status"];
          updated_at?: string;
          value?: string;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "official_channels_entity_id_fkey";
            columns: ["entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
        ];
      };
      open_data_sources: {
        Row: {
          coverage: string | null;
          id: string;
          is_demo: boolean;
          last_updated: string | null;
          license_note: string | null;
          name: string;
          portal: string;
          publisher: string;
          retrieved_at: string | null;
          row_seq: number;
          status: string;
          url: string;
          used_for: string;
        };
        Insert: {
          coverage?: string | null;
          id: string;
          is_demo?: boolean;
          last_updated?: string | null;
          license_note?: string | null;
          name: string;
          portal: string;
          publisher: string;
          retrieved_at?: string | null;
          row_seq?: never;
          status: string;
          url: string;
          used_for: string;
        };
        Update: {
          coverage?: string | null;
          id?: string;
          is_demo?: boolean;
          last_updated?: string | null;
          license_note?: string | null;
          name?: string;
          portal?: string;
          publisher?: string;
          retrieved_at?: string | null;
          row_seq?: never;
          status?: string;
          url?: string;
          used_for?: string;
        };
        Relationships: [];
      };
      partners: {
        Row: {
          abuse_contact: string;
          created_at: string;
          id: string;
          is_demo: boolean;
          is_simulated: boolean;
          name: string;
          on_burhan: boolean;
          partner_type: Database["public"]["Enums"]["partner_type"];
          request_format: string;
          row_seq: number;
          sla_hours: number;
        };
        Insert: {
          abuse_contact: string;
          created_at?: string;
          id: string;
          is_demo?: boolean;
          is_simulated?: boolean;
          name: string;
          on_burhan?: boolean;
          partner_type: Database["public"]["Enums"]["partner_type"];
          request_format: string;
          row_seq?: never;
          sla_hours: number;
        };
        Update: {
          abuse_contact?: string;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          is_simulated?: boolean;
          name?: string;
          on_burhan?: boolean;
          partner_type?: Database["public"]["Enums"]["partner_type"];
          request_format?: string;
          row_seq?: never;
          sla_hours?: number;
        };
        Relationships: [];
      };
      seal_keys: {
        Row: {
          created_at: string;
          entity_id: string;
          is_demo: boolean;
          kid: string;
          public_jwk: Json;
          retired_at: string | null;
          row_seq: number;
          status: string;
        };
        Insert: {
          created_at?: string;
          entity_id: string;
          is_demo?: boolean;
          kid: string;
          public_jwk: Json;
          retired_at?: string | null;
          row_seq?: never;
          status?: string;
        };
        Update: {
          created_at?: string;
          entity_id?: string;
          is_demo?: boolean;
          kid?: string;
          public_jwk?: Json;
          retired_at?: string | null;
          row_seq?: never;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "seal_keys_entity_id_fkey";
            columns: ["entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
        ];
      };
      seal_verifications: {
        Row: {
          code_input: string;
          created_at: string;
          id: string;
          is_demo: boolean;
          result: Database["public"]["Enums"]["seal_result"];
          row_seq: number;
          seal_id: string | null;
          sender_input: string | null;
          text_hash: string | null;
        };
        Insert: {
          code_input: string;
          created_at?: string;
          id: string;
          is_demo?: boolean;
          result: Database["public"]["Enums"]["seal_result"];
          row_seq?: never;
          seal_id?: string | null;
          sender_input?: string | null;
          text_hash?: string | null;
        };
        Update: {
          code_input?: string;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          result?: Database["public"]["Enums"]["seal_result"];
          row_seq?: never;
          seal_id?: string | null;
          sender_input?: string | null;
          text_hash?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "seal_verifications_seal_id_fkey";
            columns: ["seal_id"];
            isOneToOne: false;
            referencedRelation: "seals";
            referencedColumns: ["id"];
          },
        ];
      };
      seals: {
        Row: {
          channel: string;
          code: string;
          display_text: string | null;
          entity_id: string;
          expires_at: string;
          id: string;
          is_demo: boolean;
          issued_at: string;
          issued_by: string;
          last_verified_at: string | null;
          message_hash: string;
          recipient_hash: string | null;
          row_seq: number;
          sealed_text: string | null;
          sender_id: string;
          status: string;
          verify_count: number;
        };
        Insert: {
          channel: string;
          code: string;
          display_text?: string | null;
          entity_id: string;
          expires_at: string;
          id: string;
          is_demo?: boolean;
          issued_at?: string;
          issued_by: string;
          last_verified_at?: string | null;
          message_hash: string;
          recipient_hash?: string | null;
          row_seq?: never;
          sealed_text?: string | null;
          sender_id: string;
          status: string;
          verify_count?: number;
        };
        Update: {
          channel?: string;
          code?: string;
          display_text?: string | null;
          entity_id?: string;
          expires_at?: string;
          id?: string;
          is_demo?: boolean;
          issued_at?: string;
          issued_by?: string;
          last_verified_at?: string | null;
          message_hash?: string;
          recipient_hash?: string | null;
          row_seq?: never;
          sealed_text?: string | null;
          sender_id?: string;
          status?: string;
          verify_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "seals_entity_id_fkey";
            columns: ["entity_id"];
            isOneToOne: false;
            referencedRelation: "entities";
            referencedColumns: ["id"];
          },
        ];
      };
      signal_indicators: {
        Row: {
          indicator_id: string;
          is_demo: boolean;
          position: number;
          row_seq: number;
          signal_id: string;
        };
        Insert: {
          indicator_id: string;
          is_demo?: boolean;
          position: number;
          row_seq?: never;
          signal_id: string;
        };
        Update: {
          indicator_id?: string;
          is_demo?: boolean;
          position?: number;
          row_seq?: never;
          signal_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "signal_indicators_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "signal_indicators_signal_id_fkey";
            columns: ["signal_id"];
            isOneToOne: false;
            referencedRelation: "signals";
            referencedColumns: ["id"];
          },
        ];
      };
      signals: {
        Row: {
          anonymous: boolean;
          case_id: string | null;
          channel_type: Database["public"]["Enums"]["channel_type"] | null;
          consent: boolean;
          contact_encrypted: string | null;
          contact_provided: boolean;
          content_hash: string | null;
          content_redacted: string | null;
          created_at: string;
          id: string;
          is_demo: boolean;
          language: string | null;
          risk_score: number | null;
          row_seq: number;
          sender_input: string | null;
          source: Database["public"]["Enums"]["signal_source"];
          tracking_code: string | null;
          verdict_at_submit: Database["public"]["Enums"]["verdict"] | null;
        };
        Insert: {
          anonymous?: boolean;
          case_id?: string | null;
          channel_type?: Database["public"]["Enums"]["channel_type"] | null;
          consent?: boolean;
          contact_encrypted?: string | null;
          contact_provided?: boolean;
          content_hash?: string | null;
          content_redacted?: string | null;
          created_at?: string;
          id: string;
          is_demo?: boolean;
          language?: string | null;
          risk_score?: number | null;
          row_seq?: never;
          sender_input?: string | null;
          source: Database["public"]["Enums"]["signal_source"];
          tracking_code?: string | null;
          verdict_at_submit?: Database["public"]["Enums"]["verdict"] | null;
        };
        Update: {
          anonymous?: boolean;
          case_id?: string | null;
          channel_type?: Database["public"]["Enums"]["channel_type"] | null;
          consent?: boolean;
          contact_encrypted?: string | null;
          contact_provided?: boolean;
          content_hash?: string | null;
          content_redacted?: string | null;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          language?: string | null;
          risk_score?: number | null;
          row_seq?: never;
          sender_input?: string | null;
          source?: Database["public"]["Enums"]["signal_source"];
          tracking_code?: string | null;
          verdict_at_submit?: Database["public"]["Enums"]["verdict"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "signals_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
        ];
      };
      takedown_events: {
        Row: {
          actor_name: string;
          actor_role: string;
          attachment_path: string | null;
          created_at: string;
          event: string;
          id: string;
          is_demo: boolean;
          note: string | null;
          request_id: string;
          row_seq: number;
        };
        Insert: {
          actor_name: string;
          actor_role: string;
          attachment_path?: string | null;
          created_at?: string;
          event: string;
          id: string;
          is_demo?: boolean;
          note?: string | null;
          request_id: string;
          row_seq?: never;
        };
        Update: {
          actor_name?: string;
          actor_role?: string;
          attachment_path?: string | null;
          created_at?: string;
          event?: string;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          request_id?: string;
          row_seq?: never;
        };
        Relationships: [
          {
            foreignKeyName: "takedown_events_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "takedown_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      takedown_requests: {
        Row: {
          acknowledged_at: string | null;
          actioned_at: string | null;
          approved_by: string | null;
          case_id: string;
          created_at: string;
          evidence_pack_id: string | null;
          id: string;
          indicator_id: string;
          is_demo: boolean;
          partner_id: string;
          payload: Json;
          reason: string | null;
          request_type: Database["public"]["Enums"]["takedown_request_type"];
          row_seq: number;
          sent_at: string | null;
          status: Database["public"]["Enums"]["takedown_status"];
          summary: string;
          target_ids: string[];
          updated_at: string;
          verified_offline_at: string | null;
        };
        Insert: {
          acknowledged_at?: string | null;
          actioned_at?: string | null;
          approved_by?: string | null;
          case_id: string;
          created_at?: string;
          evidence_pack_id?: string | null;
          id: string;
          indicator_id: string;
          is_demo?: boolean;
          partner_id: string;
          payload: Json;
          reason?: string | null;
          request_type: Database["public"]["Enums"]["takedown_request_type"];
          row_seq?: never;
          sent_at?: string | null;
          status?: Database["public"]["Enums"]["takedown_status"];
          summary: string;
          target_ids?: string[];
          updated_at?: string;
          verified_offline_at?: string | null;
        };
        Update: {
          acknowledged_at?: string | null;
          actioned_at?: string | null;
          approved_by?: string | null;
          case_id?: string;
          created_at?: string;
          evidence_pack_id?: string | null;
          id?: string;
          indicator_id?: string;
          is_demo?: boolean;
          partner_id?: string;
          payload?: Json;
          reason?: string | null;
          request_type?: Database["public"]["Enums"]["takedown_request_type"];
          row_seq?: never;
          sent_at?: string | null;
          status?: Database["public"]["Enums"]["takedown_status"];
          summary?: string;
          target_ids?: string[];
          updated_at?: string;
          verified_offline_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "takedown_requests_case_id_fkey";
            columns: ["case_id"];
            isOneToOne: false;
            referencedRelation: "cases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "takedown_requests_evidence_pack_id_fkey";
            columns: ["evidence_pack_id"];
            isOneToOne: false;
            referencedRelation: "evidence_packs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "takedown_requests_indicator_id_fkey";
            columns: ["indicator_id"];
            isOneToOne: false;
            referencedRelation: "indicators";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "takedown_requests_partner_id_fkey";
            columns: ["partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      burhan__check_table: { Args: { p_table: string }; Returns: undefined };
      burhan__delete_keys: {
        Args: { p_keys: Json; p_table: string };
        Returns: number;
      };
      burhan__delete_where: {
        Args: { p_column: string; p_table: string; p_values: Json };
        Returns: number;
      };
      burhan__tables: { Args: never; Returns: Json };
      burhan__update: {
        Args: { p_rows: Json; p_table: string };
        Returns: number;
      };
      burhan__upsert: {
        Args: { p_rows: Json; p_table: string };
        Returns: number;
      };
      burhan_apply: {
        Args: { p_bump?: boolean; p_ops: Json; p_scope?: string };
        Returns: Json;
      };
      burhan_changes: { Args: never; Returns: Json };
      burhan_reset: {
        Args: { p_seeded_at: string; p_tables: Json };
        Returns: Json;
      };
      burhan_snapshot: { Args: { p_known_revision?: number }; Returns: Json };
    };
    Enums: {
      case_status:
        "new" | "triage" | "verified" | "action" | "monitoring" | "closed";
      channel_status: "active" | "delegated" | "retired" | "pending";
      channel_type:
        | "domain"
        | "website_url"
        | "email_domain"
        | "sms_sender_id"
        | "phone_number"
        | "social_account"
        | "mobile_app"
        | "payment_page";
      demo_role: "analyst" | "legal" | "comms" | "partner" | "admin";
      indicator_status:
        | "unknown"
        | "suspicious"
        | "confirmed_fake"
        | "official"
        | "benign"
        | "neutralized";
      indicator_type:
        | "domain"
        | "url"
        | "ip"
        | "phone"
        | "sms_sender"
        | "email"
        | "iban"
        | "payment_link"
        | "social_handle"
        | "mobile_app"
        | "registrar"
        | "hosting_provider"
        | "nameserver"
        | "template_hash";
      input_type:
        "link" | "sms" | "email" | "phone" | "sender_id" | "social" | "app";
      link_relation:
        | "hosted_on"
        | "registered_with"
        | "same_registrant"
        | "same_template"
        | "payment_goes_to"
        | "sent_from"
        | "links_to"
        | "resolves_to"
        | "mentions"
        | "uses_nameserver";
      lookalike_risk: "unregistered" | "watch" | "warning" | "critical";
      partner_type:
        | "telecom"
        | "registry"
        | "registrar"
        | "hosting"
        | "platform"
        | "bank"
        | "payment"
        | "app_store"
        | "other";
      seal_result:
        | "valid_match"
        | "valid_code_only"
        | "text_mismatch"
        | "sender_mismatch"
        | "expired"
        | "revoked"
        | "unknown"
        | "no_seal_gov_claim";
      severity: "low" | "medium" | "high" | "critical";
      signal_source:
        | "citizen_report"
        | "contact_centre"
        | "threat_feed"
        | "engine_detection"
        | "lookalike_watch"
        | "seal_alert";
      takedown_request_type:
        | "remove_site"
        | "suspend_domain"
        | "block_sender"
        | "block_number"
        | "freeze_account"
        | "remove_account"
        | "delist_app";
      takedown_status:
        | "draft"
        | "pending_approval"
        | "sent"
        | "received"
        | "in_progress"
        | "action_taken"
        | "cant_act"
        | "need_info"
        | "escalated"
        | "resolved";
      verdict:
        "verified_official" | "suspicious" | "confirmed_fake" | "not_verified";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      case_status: [
        "new",
        "triage",
        "verified",
        "action",
        "monitoring",
        "closed",
      ],
      channel_status: ["active", "delegated", "retired", "pending"],
      channel_type: [
        "domain",
        "website_url",
        "email_domain",
        "sms_sender_id",
        "phone_number",
        "social_account",
        "mobile_app",
        "payment_page",
      ],
      demo_role: ["analyst", "legal", "comms", "partner", "admin"],
      indicator_status: [
        "unknown",
        "suspicious",
        "confirmed_fake",
        "official",
        "benign",
        "neutralized",
      ],
      indicator_type: [
        "domain",
        "url",
        "ip",
        "phone",
        "sms_sender",
        "email",
        "iban",
        "payment_link",
        "social_handle",
        "mobile_app",
        "registrar",
        "hosting_provider",
        "nameserver",
        "template_hash",
      ],
      input_type: [
        "link",
        "sms",
        "email",
        "phone",
        "sender_id",
        "social",
        "app",
      ],
      link_relation: [
        "hosted_on",
        "registered_with",
        "same_registrant",
        "same_template",
        "payment_goes_to",
        "sent_from",
        "links_to",
        "resolves_to",
        "mentions",
        "uses_nameserver",
      ],
      lookalike_risk: ["unregistered", "watch", "warning", "critical"],
      partner_type: [
        "telecom",
        "registry",
        "registrar",
        "hosting",
        "platform",
        "bank",
        "payment",
        "app_store",
        "other",
      ],
      seal_result: [
        "valid_match",
        "valid_code_only",
        "text_mismatch",
        "sender_mismatch",
        "expired",
        "revoked",
        "unknown",
        "no_seal_gov_claim",
      ],
      severity: ["low", "medium", "high", "critical"],
      signal_source: [
        "citizen_report",
        "contact_centre",
        "threat_feed",
        "engine_detection",
        "lookalike_watch",
        "seal_alert",
      ],
      takedown_request_type: [
        "remove_site",
        "suspend_domain",
        "block_sender",
        "block_number",
        "freeze_account",
        "remove_account",
        "delist_app",
      ],
      takedown_status: [
        "draft",
        "pending_approval",
        "sent",
        "received",
        "in_progress",
        "action_taken",
        "cant_act",
        "need_info",
        "escalated",
        "resolved",
      ],
      verdict: [
        "verified_official",
        "suspicious",
        "confirmed_fake",
        "not_verified",
      ],
    },
  },
} as const;
