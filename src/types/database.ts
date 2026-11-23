export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      attendance_announcements: {
        Row: {
          audience: string[]
          created_at: string
          created_by: string
          id: string
          message: string
          occurrence_id: string
          occurrence_version: number
          queued_at: string | null
          recipient_count: number
          recipient_ids: string[]
          source_locale: string
          subject: string
        }
        Insert: {
          audience: string[]
          created_at?: string
          created_by: string
          id?: string
          message: string
          occurrence_id: string
          occurrence_version: number
          queued_at?: string | null
          recipient_count?: number
          recipient_ids: string[]
          source_locale: string
          subject: string
        }
        Update: {
          audience?: string[]
          created_at?: string
          created_by?: string
          id?: string
          message?: string
          occurrence_id?: string
          occurrence_version?: number
          queued_at?: string | null
          recipient_count?: number
          recipient_ids?: string[]
          source_locale?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_announcements_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "attendance_occurrences"
            referencedColumns: ["id"]
          },
        ]
      }
attendance_pages: {
        Row: {
          draft: Json
          draft_revision: number
          queue_id: string
          updated_at: string
        }
        Insert: {
          draft: Json
          draft_revision: number
          queue_id: string
          updated_at?: string
        }
        Update: {
          draft?: Json
          draft_revision?: number
          queue_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_pages_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_pages_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
attendance_page_revisions: {
        Row: {
          document: Json
          id: string
          published_at: string
          published_by: string | null
          queue_id: string
          revision: number
        }
        Insert: {
          document: Json
          id?: string
          published_at?: string
          published_by?: string | null
          queue_id: string
          revision: number
        }
        Update: {
          document?: Json
          id?: string
          published_at?: string
          published_by?: string | null
          queue_id?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_page_revisions_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_page_revisions_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_page_revisions_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
attendance_page_publications: {
        Row: {
          document: Json
          published_at: string
          queue_id: string
          revision: number
        }
        Insert: {
          document: Json
          published_at: string
          queue_id: string
          revision: number
        }
        Update: {
          document?: Json
          published_at?: string
          queue_id?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "attendance_page_publications_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_page_publications_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_page_publications_queue_id_revision_fkey"
            columns: ["queue_id", "revision"]
            isOneToOne: false
            referencedRelation: "attendance_page_revisions"
            referencedColumns: ["queue_id", "revision"]
          },
        ]
      }
account_subscriptions: {
        Row: {
          commission_rate: number | null
          created_at: string
          expires_at: string | null
          flat_fee: number | null
          kind: string
          owner_id: string
          plan_id: string
          started_at: string | null
          updated_at: string
        }
        Insert: {
          commission_rate?: number | null
          created_at?: string
          expires_at?: string | null
          flat_fee?: number | null
          kind?: string
          owner_id: string
          plan_id?: string
          started_at?: string | null
          updated_at?: string
        }
        Update: {
          commission_rate?: number | null
          created_at?: string
          expires_at?: string | null
          flat_fee?: number | null
          kind?: string
          owner_id?: string
          plan_id?: string
          started_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_subscriptions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_jobs: {
        Row: {
          attempts: number
          cancel_requested: boolean
          created_at: string
          error: string | null
          finished_at: string | null
          id: string
          input: Json
          max_attempts: number
          model: string | null
          provider: string | null
          purpose: string
          result: Json | null
          scope: string
          started_at: string | null
          status: string
          usage: Json | null
          user_id: string
        }
        Insert: {
          attempts?: number
          cancel_requested?: boolean
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json
          max_attempts?: number
          model?: string | null
          provider?: string | null
          purpose: string
          result?: Json | null
          scope?: string
          started_at?: string | null
          status?: string
          usage?: Json | null
          user_id: string
        }
        Update: {
          attempts?: number
          cancel_requested?: boolean
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json
          max_attempts?: number
          model?: string | null
          provider?: string | null
          purpose?: string
          result?: Json | null
          scope?: string
          started_at?: string | null
          status?: string
          usage?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_jobs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_job_checkpoints: {
        Row: {
          checkpoint: Json
          job_id: string
          locale: string
          updated_at: string
        }
        Insert: {
          checkpoint: Json
          job_id: string
          locale: string
          updated_at?: string
        }
        Update: {
          checkpoint?: Json
          job_id?: string
          locale?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_job_checkpoints_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "ai_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      analytics_snapshots: {
        Row: {
          avg_wait_seconds: number | null
          completed_count: number
          id: string
          max_wait_seconds: number | null
          min_wait_seconds: number | null
          queue_id: string
          recorded_at: string
        }
        Insert: {
          avg_wait_seconds?: number | null
          completed_count?: number
          id?: string
          max_wait_seconds?: number | null
          min_wait_seconds?: number | null
          queue_id: string
          recorded_at?: string
        }
        Update: {
          avg_wait_seconds?: number | null
          completed_count?: number
          id?: string
          max_wait_seconds?: number | null
          min_wait_seconds?: number | null
          queue_id?: string
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "analytics_snapshots_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analytics_snapshots_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_checkin_events: {
        Row: {
          action: string
          actor_id: string | null
          id: string
          metadata: Json
          method: string
          occurred_at: string
          occurrence_id: string
          operation_id: string
          registration_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          id?: string
          metadata?: Json
          method: string
          occurred_at?: string
          occurrence_id: string
          operation_id?: string
          registration_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          id?: string
          metadata?: Json
          method?: string
          occurred_at?: string
          occurrence_id?: string
          operation_id?: string
          registration_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_checkin_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_checkin_events_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "attendance_occurrences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_checkin_events_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "attendance_registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_occurrences: {
        Row: {
          capacity: number | null
          created_at: string
          delivery_scope: string
          ends_at: string
          going_count: number
          id: string
          message_version: number
          queue_id: string
          registration_close_at: string | null
          registration_open_at: string | null
          reminder_offsets_minutes: number[]
          starts_at: string
          status: string
          timezone: string
          updated_at: string
        }
        Insert: {
          capacity?: number | null
          created_at?: string
          delivery_scope?: string
          ends_at: string
          going_count?: number
          id?: string
          message_version?: number
          queue_id: string
          registration_close_at?: string | null
          registration_open_at?: string | null
          reminder_offsets_minutes?: number[]
          starts_at: string
          status?: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          capacity?: number | null
          created_at?: string
          delivery_scope?: string
          ends_at?: string
          going_count?: number
          id?: string
          message_version?: number
          queue_id?: string
          registration_close_at?: string | null
          registration_open_at?: string | null
          reminder_offsets_minutes?: number[]
          starts_at?: string
          status?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_occurrences_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_occurrences_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_registrations: {
        Row: {
          attendance_status: string
          checked_in_at: string | null
          checked_out_at: string | null
          created_at: string
          guest_email: string | null
          guest_locale: string
          guest_name: string | null
          guest_phone: string | null
          id: string
          manage_token_encrypted: string | null
          manage_token_hash: string
          message_version: number
          occurrence_id: string
          qr_secret_encrypted: string | null
          qr_secret_hash: string
          recovery_code_encrypted: string | null
          recovery_code_hash: string
          rsvp_status: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          attendance_status?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          created_at?: string
          guest_email?: string | null
          guest_locale?: string
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          manage_token_encrypted?: string | null
          manage_token_hash: string
          message_version?: number
          occurrence_id: string
          qr_secret_encrypted?: string | null
          qr_secret_hash: string
          recovery_code_encrypted?: string | null
          recovery_code_hash: string
          rsvp_status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attendance_status?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          created_at?: string
          guest_email?: string | null
          guest_locale?: string
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          manage_token_encrypted?: string | null
          manage_token_hash?: string
          message_version?: number
          occurrence_id?: string
          qr_secret_encrypted?: string | null
          qr_secret_hash?: string
          recovery_code_encrypted?: string | null
          recovery_code_hash?: string
          rsvp_status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_registrations_occurrence_id_fkey"
            columns: ["occurrence_id"]
            isOneToOne: false
            referencedRelation: "attendance_occurrences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_registrations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          created_at: string
          email: string | null
          id: string
          name: string
          note: string | null
          owner_id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          name: string
          note?: string | null
          owner_id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          note?: string | null
          owner_id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      device_tokens: {
        Row: {
          created_at: string
          id: string
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          platform?: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      language_resources: {
        Row: {
          code: string
          data: Json
          published_at: string | null
          published_version: string | null
          translated_count: number
          updated_at: string
          updated_by: string | null
          version: string
        }
        Insert: {
          code: string
          data: Json
          published_at?: string | null
          published_version?: string | null
          translated_count?: number
          updated_at?: string
          updated_by?: string | null
          version: string
        }
        Update: {
          code?: string
          data?: Json
          published_at?: string | null
          published_version?: string | null
          translated_count?: number
          updated_at?: string
          updated_by?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "language_resources_code_fkey"
            columns: ["code"]
            isOneToOne: true
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "language_resources_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      languages: {
        Row: {
          code: string
          created_at: string
          enabled: boolean
          english_name: string
          flag: string | null
          native_name: string
          rtl: boolean
          sort_order: number
        }
        Insert: {
          code: string
          created_at?: string
          enabled?: boolean
          english_name: string
          flag?: string | null
          native_name: string
          rtl?: boolean
          sort_order?: number
        }
        Update: {
          code?: string
          created_at?: string
          enabled?: boolean
          english_name?: string
          flag?: string | null
          native_name?: string
          rtl?: boolean
          sort_order?: number
        }
        Relationships: []
      }
      notifications: {
        Row: {
          attempts: number
          attendance_occurrence_id: string | null
          attendance_registration_id: string | null
          channel: string
          claim_token: string | null
          claimed_at: string | null
          content: string | null
          created_at: string
          data: Json
          dedupe_key: string | null
          delivery_scope: string
          delivery_started_at: string | null
          dispatched_at: string | null
          id: string
          next_attempt_at: string | null
          occurrence_version: number | null
          payload_encrypted: string | null
          recipient_email: string | null
          recipient_locale: string | null
          registration_version: number | null
          scheduled_at: string
          sent_at: string | null
          sent_error: string | null
          status: string
          ticket_id: string | null
          title: string | null
          type: string
          user_id: string | null
        }
        Insert: {
          attempts?: number
          attendance_occurrence_id?: string | null
          attendance_registration_id?: string | null
          channel?: string
          claim_token?: string | null
          claimed_at?: string | null
          content?: string | null
          created_at?: string
          data?: Json
          dedupe_key?: string | null
          delivery_scope?: string
          delivery_started_at?: string | null
          dispatched_at?: string | null
          id?: string
          next_attempt_at?: string | null
          occurrence_version?: number | null
          payload_encrypted?: string | null
          recipient_email?: string | null
          recipient_locale?: string | null
          registration_version?: number | null
          scheduled_at?: string
          sent_at?: string | null
          sent_error?: string | null
          status?: string
          ticket_id?: string | null
          title?: string | null
          type: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          attendance_occurrence_id?: string | null
          attendance_registration_id?: string | null
          channel?: string
          claim_token?: string | null
          claimed_at?: string | null
          content?: string | null
          created_at?: string
          data?: Json
          dedupe_key?: string | null
          delivery_scope?: string
          delivery_started_at?: string | null
          dispatched_at?: string | null
          id?: string
          next_attempt_at?: string | null
          occurrence_version?: number | null
          payload_encrypted?: string | null
          recipient_email?: string | null
          recipient_locale?: string | null
          registration_version?: number | null
          scheduled_at?: string
          sent_at?: string | null
          sent_error?: string | null
          status?: string
          ticket_id?: string | null
          title?: string | null
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_attendance_occurrence_id_fkey"
            columns: ["attendance_occurrence_id"]
            isOneToOne: false
            referencedRelation: "attendance_occurrences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_attendance_registration_id_fkey"
            columns: ["attendance_registration_id"]
            isOneToOne: false
            referencedRelation: "attendance_registrations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      operator_assignments: {
        Row: {
          assignment_id: string
          created_at: string
          id: string
          operator_id: string
          queue_id: string | null
        }
        Insert: {
          assignment_id: string
          created_at?: string
          id?: string
          operator_id: string
          queue_id?: string | null
        }
        Update: {
          assignment_id?: string
          created_at?: string
          id?: string
          operator_id?: string
          queue_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operator_assignments_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_assignments_operator_id_fkey"
            columns: ["operator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_assignments_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_assignments_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      operator_invitations: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          metadata: Json | null
          queue_id: string
          status: Database["public"]["Enums"]["invitation_status"]
          token: string
          used_at: string | null
          used_by: string | null
        }
        Insert: {
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          metadata?: Json | null
          queue_id: string
          status?: Database["public"]["Enums"]["invitation_status"]
          token?: string
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          metadata?: Json | null
          queue_id?: string
          status?: Database["public"]["Enums"]["invitation_status"]
          token?: string
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operator_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_invitations_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_invitations_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_invitations_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_translations: {
        Row: {
          address: string | null
          ai_content_hash: string | null
          ai_model: string | null
          ai_translated_at: string | null
          city: string | null
          country: string | null
          country_code: string | null
          description: string | null
          locale: string
          manual_edited_at: string | null
          name: string | null
          organization_id: string
          postcode: string | null
          state_region: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          address?: string | null
          ai_content_hash?: string | null
          ai_model?: string | null
          ai_translated_at?: string | null
          city?: string | null
          country?: string | null
          country_code?: string | null
          description?: string | null
          locale: string
          manual_edited_at?: string | null
          name?: string | null
          organization_id: string
          postcode?: string | null
          state_region?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address?: string | null
          ai_content_hash?: string | null
          ai_model?: string | null
          ai_translated_at?: string | null
          city?: string | null
          country?: string | null
          country_code?: string | null
          description?: string | null
          locale?: string
          manual_edited_at?: string | null
          name?: string | null
          organization_id?: string
          postcode?: string | null
          state_region?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_translations_locale_fkey"
            columns: ["locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organization_translations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_translations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_translations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          category: string | null
          commission_rate: number | null
          contact_email: string | null
          contact_phone: string | null
          created_at: string
          default_locale: string
          flat_fee: number | null
          id: string
          is_indexable: boolean
          latitude: number | null
          logo_svg: string | null
          longitude: number | null
          owner_id: string
          registration_id: string | null
          review_note: string | null
          reviewed_at: string | null
          status: string
          submitted_at: string | null
          subscription_end: string | null
          subscription_start: string | null
          subscription_tier: string
          updated_at: string
          website: string | null
        }
        Insert: {
          category?: string | null
          commission_rate?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          default_locale?: string
          flat_fee?: number | null
          id?: string
          is_indexable?: boolean
          latitude?: number | null
          logo_svg?: string | null
          longitude?: number | null
          owner_id: string
          registration_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string
          submitted_at?: string | null
          subscription_end?: string | null
          subscription_start?: string | null
          subscription_tier?: string
          updated_at?: string
          website?: string | null
        }
        Update: {
          category?: string | null
          commission_rate?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          default_locale?: string
          flat_fee?: number | null
          id?: string
          is_indexable?: boolean
          latitude?: number | null
          logo_svg?: string | null
          longitude?: number | null
          owner_id?: string
          registration_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string
          submitted_at?: string | null
          subscription_end?: string | null
          subscription_start?: string | null
          subscription_tier?: string
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_default_locale_fk"
            columns: ["default_locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_intents: {
        Row: {
          amount: number
          assignment_id: string | null
          created_at: string
          currency: string
          error: string | null
          id: string
          order_id: number
          org_id: string | null
          payment_id: string | null
          plan_id: string | null
          platform: string
          queue_id: string | null
          slot_end: string | null
          slot_start: string | null
          status: string
          subscription_kind: string | null
          ticket_id: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          amount: number
          assignment_id?: string | null
          created_at?: string
          currency?: string
          error?: string | null
          id?: string
          order_id: number
          org_id?: string | null
          payment_id?: string | null
          plan_id?: string | null
          platform?: string
          queue_id?: string | null
          slot_end?: string | null
          slot_start?: string | null
          status?: string
          subscription_kind?: string | null
          ticket_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          amount?: number
          assignment_id?: string | null
          created_at?: string
          currency?: string
          error?: string | null
          id?: string
          order_id?: number
          org_id?: string | null
          payment_id?: string | null
          plan_id?: string | null
          platform?: string
          queue_id?: string | null
          slot_end?: string | null
          slot_start?: string | null
          status?: string
          subscription_kind?: string | null
          ticket_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_intents_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_intents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payouts: {
        Row: {
          created_at: string
          id: string
          net_payout: number
          organization_id: string
          paid_at: string | null
          period_end: string
          period_start: string
          status: string
          total_commission: number
          total_revenue: number
          total_tickets: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          net_payout?: number
          organization_id: string
          paid_at?: string | null
          period_end: string
          period_start: string
          status?: string
          total_commission?: number
          total_revenue?: number
          total_tickets?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          net_payout?: number
          organization_id?: string
          paid_at?: string | null
          period_end?: string
          period_start?: string
          status?: string
          total_commission?: number
          total_revenue?: number
          total_tickets?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          first_name: string | null
          id: string
          is_admin: boolean
          is_operator: boolean
          is_queue_owner: boolean
          is_reviewer: boolean
          last_name: string | null
          locale: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          first_name?: string | null
          id: string
          is_admin?: boolean
          is_operator?: boolean
          is_queue_owner?: boolean
          is_reviewer?: boolean
          last_name?: string | null
          locale?: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          first_name?: string | null
          id?: string
          is_admin?: boolean
          is_operator?: boolean
          is_queue_owner?: boolean
          is_reviewer?: boolean
          last_name?: string | null
          locale?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      queue_assignment_translations: {
        Row: {
          assignment_id: string
          description: string | null
          field_hashes: Json
          locale: string
          name: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          assignment_id: string
          description?: string | null
          field_hashes?: Json
          locale: string
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assignment_id?: string
          description?: string | null
          field_hashes?: Json
          locale?: string
          name?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "queue_assignment_translations_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_assignment_translations_locale_fkey"
            columns: ["locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "queue_assignment_translations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_assignments: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          operator_count: number
          organization_id: string | null
          parent_id: string | null
          queue_id: string | null
          scope: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          operator_count?: number
          organization_id?: string | null
          parent_id?: string | null
          queue_id?: string | null
          scope?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          operator_count?: number
          organization_id?: string | null
          parent_id?: string | null
          queue_id?: string | null
          scope?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_assignments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_assignments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_assignments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_assignments_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_assignments_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_monitors: {
        Row: {
          created_at: string
          email: string
          id: string
          queue_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          queue_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          queue_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_monitors_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_monitors_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: true
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_operators: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          operator_id: string
          queue_id: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          operator_id: string
          queue_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          operator_id?: string
          queue_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_operators_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_operators_operator_id_fkey"
            columns: ["operator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_operators_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_operators_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_translations: {
        Row: {
          address: string | null
          ai_content_hash: string | null
          ai_model: string | null
          ai_translated_at: string | null
          city: string | null
          country: string | null
          country_code: string | null
          description: string | null
          locale: string
          manual_edited_at: string | null
          name: string | null
          postcode: string | null
          queue_id: string
          state_region: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          address?: string | null
          ai_content_hash?: string | null
          ai_model?: string | null
          ai_translated_at?: string | null
          city?: string | null
          country?: string | null
          country_code?: string | null
          description?: string | null
          locale: string
          manual_edited_at?: string | null
          name?: string | null
          postcode?: string | null
          queue_id: string
          state_region?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address?: string | null
          ai_content_hash?: string | null
          ai_model?: string | null
          ai_translated_at?: string | null
          city?: string | null
          country?: string | null
          country_code?: string | null
          description?: string | null
          locale?: string
          manual_edited_at?: string | null
          name?: string | null
          postcode?: string | null
          queue_id?: string
          state_region?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "queue_translations_locale_fkey"
            columns: ["locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "queue_translations_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_translations_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_translations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      queues: {
        Row: {
          calendar_horizon: string
          capacity: number | null
          category: string
          cover_image_url: string | null
          created_at: string
          currency: string
          default_locale: string
          featured_until: string | null
          id: string
          is_indexable: boolean
          is_paid: boolean
          latitude: number | null
          longitude: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          monitor_auto_print: boolean
          monitor_qr_scanner: boolean
          monitor_sound: string
          monitor_theme: string
          organization_id: string | null
          owner_id: string
          public_code: string
          slot_duration: number | null
          status: Database["public"]["Enums"]["queue_status"]
          ticket_price: number | null
          timezone: string
          updated_at: string
          verification_method: Database["public"]["Enums"]["verification_method"]
          visibility: string
          working_hours: Json
        }
        Insert: {
          calendar_horizon?: string
          capacity?: number | null
          category?: string
          cover_image_url?: string | null
          created_at?: string
          currency?: string
          default_locale?: string
          featured_until?: string | null
          id?: string
          is_indexable?: boolean
          is_paid?: boolean
          latitude?: number | null
          longitude?: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          monitor_auto_print?: boolean
          monitor_qr_scanner?: boolean
          monitor_sound?: string
          monitor_theme?: string
          organization_id?: string | null
          owner_id: string
          public_code?: string
          slot_duration?: number | null
          status?: Database["public"]["Enums"]["queue_status"]
          ticket_price?: number | null
          timezone?: string
          updated_at?: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
          visibility?: string
          working_hours?: Json
        }
        Update: {
          calendar_horizon?: string
          capacity?: number | null
          category?: string
          cover_image_url?: string | null
          created_at?: string
          currency?: string
          default_locale?: string
          featured_until?: string | null
          id?: string
          is_indexable?: boolean
          is_paid?: boolean
          latitude?: number | null
          longitude?: number | null
          mode?: Database["public"]["Enums"]["queue_mode"]
          monitor_auto_print?: boolean
          monitor_qr_scanner?: boolean
          monitor_sound?: string
          monitor_theme?: string
          organization_id?: string | null
          owner_id?: string
          public_code?: string
          slot_duration?: number | null
          status?: Database["public"]["Enums"]["queue_status"]
          ticket_price?: number | null
          timezone?: string
          updated_at?: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
          visibility?: string
          working_hours?: Json
        }
        Relationships: [
          {
            foreignKeyName: "queues_default_locale_fk"
            columns: ["default_locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "queues_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queues_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queues_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      slot_offers: {
        Row: {
          assignment_id: string | null
          auto: boolean
          created_at: string
          expires_at: string
          id: string
          last_notified_at: string | null
          offered_at: string
          queue_id: string
          resolved_at: string | null
          slot_end: string | null
          slot_start: string
          status: string
          user_id: string
          watch_id: string
        }
        Insert: {
          assignment_id?: string | null
          auto?: boolean
          created_at?: string
          expires_at: string
          id?: string
          last_notified_at?: string | null
          offered_at?: string
          queue_id: string
          resolved_at?: string | null
          slot_end?: string | null
          slot_start: string
          status?: string
          user_id: string
          watch_id: string
        }
        Update: {
          assignment_id?: string | null
          auto?: boolean
          created_at?: string
          expires_at?: string
          id?: string
          last_notified_at?: string | null
          offered_at?: string
          queue_id?: string
          resolved_at?: string | null
          slot_end?: string | null
          slot_start?: string
          status?: string
          user_id?: string
          watch_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "slot_offers_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_offers_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_offers_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_offers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_offers_watch_id_fkey"
            columns: ["watch_id"]
            isOneToOne: false
            referencedRelation: "slot_watches"
            referencedColumns: ["id"]
          },
        ]
      }
      slot_releases: {
        Row: {
          assignment_id: string | null
          created_at: string
          id: string
          processed_at: string | null
          queue_id: string
          slot_start: string
        }
        Insert: {
          assignment_id?: string | null
          created_at?: string
          id?: string
          processed_at?: string | null
          queue_id: string
          slot_start: string
        }
        Update: {
          assignment_id?: string | null
          created_at?: string
          id?: string
          processed_at?: string | null
          queue_id?: string
          slot_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "slot_releases_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_releases_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_releases_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
        ]
      }
      slot_watches: {
        Row: {
          active: boolean
          armed_at: string
          assignment_id: string | null
          auto_apply: boolean
          created_at: string
          fulfilled_at: string | null
          id: string
          missed_at: string | null
          queue_id: string
          range_end: string
          range_start: string
          re_alert: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          armed_at?: string
          assignment_id?: string | null
          auto_apply?: boolean
          created_at?: string
          fulfilled_at?: string | null
          id?: string
          missed_at?: string | null
          queue_id: string
          range_end: string
          range_start: string
          re_alert?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          armed_at?: string
          assignment_id?: string | null
          auto_apply?: boolean
          created_at?: string
          fulfilled_at?: string | null
          id?: string
          missed_at?: string | null
          queue_id?: string
          range_end?: string
          range_start?: string
          re_alert?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "slot_watches_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_watches_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_watches_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_watches_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      static_route_indexing: {
        Row: {
          is_indexable: boolean
          route_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          is_indexable?: boolean
          route_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          is_indexable?: boolean
          route_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "static_route_indexing_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          commission_rate: number | null
          created_at: string
          description: string | null
          feature_list: Json
          features: Json
          flat_fee: number | null
          id: string
          kind: string
          max_queues: number | null
          name: string
          price_monthly: number
          sort_order: number
        }
        Insert: {
          commission_rate?: number | null
          created_at?: string
          description?: string | null
          feature_list?: Json
          features?: Json
          flat_fee?: number | null
          id: string
          kind?: string
          max_queues?: number | null
          name: string
          price_monthly: number
          sort_order?: number
        }
        Update: {
          commission_rate?: number | null
          created_at?: string
          description?: string | null
          feature_list?: Json
          features?: Json
          flat_fee?: number | null
          id?: string
          kind?: string
          max_queues?: number | null
          name?: string
          price_monthly?: number
          sort_order?: number
        }
        Relationships: []
      }
      tickets: {
        Row: {
          amount_paid: number | null
          assignment_id: string | null
          booking_time: string
          check_in_deadline: string | null
          checked_in_at: string | null
          client_id: string | null
          client_paid: boolean | null
          completion_time: string | null
          confirmation_code: string | null
          created_at: string
          currency: string | null
          id: string
          org_payout: number | null
          payment_id: string | null
          payment_status: string
          platform_fee: number | null
          position: number | null
          queue_id: string
          service_start_time: string | null
          slot_end: string | null
          slot_start: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          ticket_number: string | null
          updated_at: string
          user_id: string | null
          verification_method: Database["public"]["Enums"]["verification_method"]
        }
        Insert: {
          amount_paid?: number | null
          assignment_id?: string | null
          booking_time?: string
          check_in_deadline?: string | null
          checked_in_at?: string | null
          client_id?: string | null
          client_paid?: boolean | null
          completion_time?: string | null
          confirmation_code?: string | null
          created_at?: string
          currency?: string | null
          id?: string
          org_payout?: number | null
          payment_id?: string | null
          payment_status?: string
          platform_fee?: number | null
          position?: number | null
          queue_id: string
          service_start_time?: string | null
          slot_end?: string | null
          slot_start?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          ticket_number?: string | null
          updated_at?: string
          user_id?: string | null
          verification_method?: Database["public"]["Enums"]["verification_method"]
        }
        Update: {
          amount_paid?: number | null
          assignment_id?: string | null
          booking_time?: string
          check_in_deadline?: string | null
          checked_in_at?: string | null
          client_id?: string | null
          client_paid?: boolean | null
          completion_time?: string | null
          confirmation_code?: string | null
          created_at?: string
          currency?: string | null
          id?: string
          org_payout?: number | null
          payment_id?: string | null
          payment_status?: string
          platform_fee?: number | null
          position?: number | null
          queue_id?: string
          service_start_time?: string | null
          slot_end?: string | null
          slot_start?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          ticket_number?: string | null
          updated_at?: string
          user_id?: string | null
          verification_method?: Database["public"]["Enums"]["verification_method"]
        }
        Relationships: [
          {
            foreignKeyName: "tickets_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "queue_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      organizations_with_content: {
        Row: {
          address: string | null
          category: string | null
          city: string | null
          commission_rate: number | null
          contact_email: string | null
          contact_phone: string | null
          country: string | null
          country_code: string | null
          created_at: string | null
          default_locale: string | null
          description: string | null
          flat_fee: number | null
          id: string | null
          is_indexable: boolean | null
          latitude: number | null
          logo_svg: string | null
          longitude: number | null
          name: string | null
          owner_id: string | null
          postcode: string | null
          registration_id: string | null
          review_note: string | null
          reviewed_at: string | null
          state_region: string | null
          status: string | null
          submitted_at: string | null
          subscription_end: string | null
          subscription_start: string | null
          subscription_tier: string | null
          translations: Json | null
          updated_at: string | null
          website: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_default_locale_fk"
            columns: ["default_locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      queues_with_content: {
        Row: {
          address: string | null
          calendar_horizon: string | null
          capacity: number | null
          category: string | null
          city: string | null
          country: string | null
          country_code: string | null
          cover_image_url: string | null
          created_at: string | null
          currency: string | null
          default_locale: string | null
          description: string | null
          featured_until: string | null
          id: string | null
          is_indexable: boolean | null
          is_paid: boolean | null
          latitude: number | null
          longitude: number | null
          mode: Database["public"]["Enums"]["queue_mode"] | null
          monitor_auto_print: boolean | null
          monitor_qr_scanner: boolean | null
          monitor_sound: string | null
          monitor_theme: string | null
          name: string | null
          organization_default_locale: string | null
          organization_id: string | null
          organization_name: string | null
          organization_status: string | null
          organization_translations: Json | null
          owner_id: string | null
          postcode: string | null
          public_code: string | null
          slot_duration: number | null
          state_region: string | null
          status: Database["public"]["Enums"]["queue_status"] | null
          ticket_price: number | null
          timezone: string | null
          translations: Json | null
          updated_at: string | null
          verification_method:
            | Database["public"]["Enums"]["verification_method"]
            | null
          visibility: string | null
          working_hours: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_default_locale_fk"
            columns: ["organization_default_locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "queues_default_locale_fk"
            columns: ["default_locale"]
            isOneToOne: false
            referencedRelation: "languages"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "queues_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queues_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations_with_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queues_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_queue_operator: {
        Args: {
          p_assignment_ids: string[]
          p_operator_id: string
          p_queue_id: string
        }
        Returns: undefined
      }
      any_queue_access: { Args: { q_id: string }; Returns: boolean }
      check_email_exists: { Args: { p_email: string }; Returns: boolean }
      check_queue_invitation: {
        Args: { p_email: string; p_queue_id: string }
        Returns: boolean
      }
      count_queue_tickets: { Args: { q_id: string }; Returns: number }
      get_assignment_operator_count: {
        Args: { p_assignment_id: string }
        Returns: number
      }
      get_invitation_by_token: {
        Args: { p_token: string }
        Returns: {
          email: string
          expires_at: string
          id: string
          queue_id: string
          status: Database["public"]["Enums"]["invitation_status"]
        }[]
      }
      get_next_ticket_number: { Args: { q_id: string }; Returns: Json }
      get_pending_invitations: {
        Args: { p_email: string }
        Returns: {
          created_at: string
          id: string
          invited_by_name: string
          org_name: string
          queue_id: string
          queue_name: string
          token: string
        }[]
      }
      get_queue_operator_count: {
        Args: { p_queue_id: string }
        Returns: number
      }
      is_admin: { Args: never; Returns: boolean }
      is_org_owner: { Args: { target_org_id: string }; Returns: boolean }
      is_queue_operator: { Args: { target_queue_id: string }; Returns: boolean }
      is_queue_owner: { Args: { target_queue_id: string }; Returns: boolean }
      is_queue_staff: { Args: { target_queue_id: string }; Returns: boolean }
      owner_can_select_own_queue: { Args: { q_id: string }; Returns: boolean }
      redeem_invitation: { Args: { p_token: string }; Returns: string }
      set_operator_assignments: {
        Args: {
          p_assignment_ids: string[]
          p_operator_id: string
          p_queue_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      invitation_status: "pending" | "accepted" | "expired" | "revoked"
      queue_mode: "queue" | "booking" | "attendance"
      queue_status: "active" | "paused" | "closed"
      ticket_status:
        | "waiting"
        | "called"
        | "in_progress"
        | "completed"
        | "cancelled"
        | "no_show"
      verification_method: "none" | "qr" | "geolocation" | "otp"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      invitation_status: ["pending", "accepted", "expired", "revoked"],
      queue_mode: ["queue", "booking", "attendance"],
      queue_status: ["active", "paused", "closed"],
      ticket_status: [
        "waiting",
        "called",
        "in_progress",
        "completed",
        "cancelled",
        "no_show",
      ],
      verification_method: ["none", "qr", "geolocation", "otp"],
    },
  },
} as const
