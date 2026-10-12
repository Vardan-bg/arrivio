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
          ends_at: string
          id: string
          queue_id: string
          registration_close_at: string | null
          registration_open_at: string | null
          starts_at: string
          status: string
          timezone: string
          updated_at: string
        }
        Insert: {
          capacity?: number | null
          created_at?: string
          ends_at: string
          id?: string
          queue_id: string
          registration_close_at?: string | null
          registration_open_at?: string | null
          starts_at: string
          status?: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          capacity?: number | null
          created_at?: string
          ends_at?: string
          id?: string
          queue_id?: string
          registration_close_at?: string | null
          registration_open_at?: string | null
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
        ]
      }
      attendance_registrations: {
        Row: {
          attendance_status: string
          checked_in_at: string | null
          checked_out_at: string | null
          created_at: string
          guest_email: string | null
          guest_name: string | null
          guest_phone: string | null
          id: string
          manage_token_hash: string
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
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          manage_token_hash: string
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
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          manage_token_hash?: string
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
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          parent_id: string | null
          queue_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          parent_id?: string | null
          queue_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          queue_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categories_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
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
      notifications: {
        Row: {
          channel: string
          content: string | null
          created_at: string
          dedupe_key: string | null
          dispatched_at: string | null
          id: string
          sent_at: string | null
          sent_error: string | null
          status: string
          ticket_id: string | null
          title: string | null
          type: string
          user_id: string
        }
        Insert: {
          channel?: string
          content?: string | null
          created_at?: string
          dedupe_key?: string | null
          dispatched_at?: string | null
          id?: string
          sent_at?: string | null
          sent_error?: string | null
          status?: string
          ticket_id?: string | null
          title?: string | null
          type: string
          user_id: string
        }
        Update: {
          channel?: string
          content?: string | null
          created_at?: string
          dedupe_key?: string | null
          dispatched_at?: string | null
          id?: string
          sent_at?: string | null
          sent_error?: string | null
          status?: string
          ticket_id?: string | null
          title?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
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
            foreignKeyName: "operator_invitations_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          address: string | null
          category: string | null
          city: string | null
          commission_rate: number | null
          contact_email: string | null
          contact_phone: string | null
          country: string | null
          country_code: string | null
          created_at: string
          default_locale: string
          description: string | null
          flat_fee: number | null
          id: string
          latitude: number | null
          logo_svg: string | null
          longitude: number | null
          name: string
          owner_id: string
          postcode: string | null
          registration_id: string | null
          review_note: string | null
          reviewed_at: string | null
          state_region: string | null
          status: string
          submitted_at: string | null
          subscription_end: string | null
          subscription_start: string | null
          subscription_tier: string
          updated_at: string
          website: string | null
        }
        Insert: {
          address?: string | null
          category?: string | null
          city?: string | null
          commission_rate?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          default_locale?: string
          description?: string | null
          flat_fee?: number | null
          id?: string
          latitude?: number | null
          logo_svg?: string | null
          longitude?: number | null
          name: string
          owner_id: string
          postcode?: string | null
          registration_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          state_region?: string | null
          status?: string
          submitted_at?: string | null
          subscription_end?: string | null
          subscription_start?: string | null
          subscription_tier?: string
          updated_at?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          category?: string | null
          city?: string | null
          commission_rate?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          default_locale?: string
          description?: string | null
          flat_fee?: number | null
          id?: string
          latitude?: number | null
          logo_svg?: string | null
          longitude?: number | null
          name?: string
          owner_id?: string
          postcode?: string | null
          registration_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          state_region?: string | null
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
          user_id: string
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
          user_id: string
        }
        Update: {
          amount?: number
          assignment_id?: string | null
          created_at?: string
          currency?: string
          error?: string | null
          id?: string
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
          user_id?: string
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
            foreignKeyName: "payment_intents_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "queues"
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
        ]
      }
      queues: {
        Row: {
          address: string | null
          calendar_horizon: string
          capacity: number | null
          category: string
          city: string | null
          country: string | null
          country_code: string | null
          cover_image_url: string | null
          created_at: string
          currency: string
          default_locale: string
          description: string | null
          featured_until: string | null
          id: string
          is_paid: boolean
          latitude: number | null
          longitude: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          monitor_sound: string
          monitor_theme: string
          name: string
          organization_id: string | null
          owner_id: string
          postcode: string | null
          slot_duration: number | null
          state_region: string | null
          status: Database["public"]["Enums"]["queue_status"]
          ticket_price: number | null
          timezone: string
          updated_at: string
          verification_method: Database["public"]["Enums"]["verification_method"]
          visibility: string
          working_hours: Json
        }
        Insert: {
          address?: string | null
          calendar_horizon?: string
          capacity?: number | null
          category?: string
          city?: string | null
          country?: string | null
          country_code?: string | null
          cover_image_url?: string | null
          created_at?: string
          currency?: string
          default_locale?: string
          description?: string | null
          featured_until?: string | null
          id?: string
          is_paid?: boolean
          latitude?: number | null
          longitude?: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          monitor_sound?: string
          monitor_theme?: string
          name: string
          organization_id?: string | null
          owner_id: string
          postcode?: string | null
          slot_duration?: number | null
          state_region?: string | null
          status?: Database["public"]["Enums"]["queue_status"]
          ticket_price?: number | null
          timezone?: string
          updated_at?: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
          visibility?: string
          working_hours?: Json
        }
        Update: {
          address?: string | null
          calendar_horizon?: string
          capacity?: number | null
          category?: string
          city?: string | null
          country?: string | null
          country_code?: string | null
          cover_image_url?: string | null
          created_at?: string
          currency?: string
          default_locale?: string
          description?: string | null
          featured_until?: string | null
          id?: string
          is_paid?: boolean
          latitude?: number | null
          longitude?: number | null
          mode?: Database["public"]["Enums"]["queue_mode"]
          monitor_sound?: string
          monitor_theme?: string
          name?: string
          organization_id?: string | null
          owner_id?: string
          postcode?: string | null
          slot_duration?: number | null
          state_region?: string | null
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
            foreignKeyName: "queues_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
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
          category_id: string | null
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
          user_id: string
          verification_method: Database["public"]["Enums"]["verification_method"]
        }
        Insert: {
          amount_paid?: number | null
          assignment_id?: string | null
          booking_time?: string
          category_id?: string | null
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
          user_id: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
        }
        Update: {
          amount_paid?: number | null
          assignment_id?: string | null
          booking_time?: string
          category_id?: string | null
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
          user_id?: string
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
            foreignKeyName: "tickets_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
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
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
