export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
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
      notifications: {
        Row: {
          content: string | null
          created_at: string
          id: string
          sent_at: string | null
          status: string
          ticket_id: string | null
          type: string
          user_id: string
        }
        Insert: {
          content?: string | null
          created_at?: string
          id?: string
          sent_at?: string | null
          status?: string
          ticket_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          content?: string | null
          created_at?: string
          id?: string
          sent_at?: string | null
          status?: string
          ticket_id?: string | null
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
          queue_id: string
        }
        Insert: {
          assignment_id: string
          created_at?: string
          id?: string
          operator_id: string
          queue_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          id?: string
          operator_id?: string
          queue_id?: string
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
          created_at: string
          description: string | null
          id: string
          logo_svg: string | null
          name: string
          owner_id: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          description?: string | null
          id?: string
          logo_svg?: string | null
          name: string
          owner_id: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          description?: string | null
          id?: string
          logo_svg?: string | null
          name?: string
          owner_id?: string
          updated_at?: string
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
          parent_id: string | null
          queue_id: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          parent_id?: string | null
          queue_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          queue_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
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
          password: string
          queue_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          password: string
          queue_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          password?: string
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
          capacity: number | null
          category: string
          city: string | null
          country: string | null
          country_code: string | null
          created_at: string
          description: string | null
          id: string
          latitude: number | null
          longitude: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          slot_duration: number | null
          slot_capacity: number | null
          monitor_theme: string
          monitor_sound: string
          name: string
          organization_id: string
          owner_id: string
          postcode: string | null
          state_region: string | null
          status: Database["public"]["Enums"]["queue_status"]
          updated_at: string
          verification_method: Database["public"]["Enums"]["verification_method"]
          working_hours: Json
        }
        Insert: {
          address?: string | null
          capacity?: number | null
          category?: string
          city?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          description?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          mode: Database["public"]["Enums"]["queue_mode"]
          slot_duration?: number | null
          slot_capacity?: number | null
          monitor_theme?: string
          monitor_sound?: string
          name: string
          organization_id: string
          owner_id: string
          postcode?: string | null
          state_region?: string | null
          status?: Database["public"]["Enums"]["queue_status"]
          updated_at?: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
          working_hours?: Json
        }
        Update: {
          address?: string | null
          capacity?: number | null
          category?: string
          city?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          description?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          mode?: Database["public"]["Enums"]["queue_mode"]
          slot_duration?: number | null
          slot_capacity?: number | null
          monitor_theme?: string
          monitor_sound?: string
          name?: string
          organization_id?: string
          owner_id?: string
          postcode?: string | null
          state_region?: string | null
          status?: Database["public"]["Enums"]["queue_status"]
          updated_at?: string
          verification_method?: Database["public"]["Enums"]["verification_method"]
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
      tickets: {
        Row: {
          assignment_id: string | null
          booking_time: string
          category_id: string | null
          check_in_deadline: string | null
          checked_in_at: string | null
          completion_time: string | null
          confirmation_code: string | null
          created_at: string
          id: string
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
          assignment_id?: string | null
          booking_time?: string
          category_id?: string | null
          check_in_deadline?: string | null
          checked_in_at?: string | null
          completion_time?: string | null
          confirmation_code?: string | null
          created_at?: string
          id?: string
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
          assignment_id?: string | null
          booking_time?: string
          category_id?: string | null
          check_in_deadline?: string | null
          checked_in_at?: string | null
          completion_time?: string | null
          confirmation_code?: string | null
          created_at?: string
          id?: string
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
      check_email_exists: { Args: { p_email: string }; Returns: boolean }
      check_queue_invitation: {
        Args: { p_email: string; p_queue_id: string }
        Returns: boolean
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
      get_queue_monitor_credentials: {
        Args: { p_queue_id: string }
        Returns: {
          email: string
          password: string
        }[]
      }
      is_admin: { Args: never; Returns: boolean }
      is_queue_operator: { Args: { target_queue_id: string }; Returns: boolean }
      is_queue_owner: { Args: { target_queue_id: string }; Returns: boolean }
      is_queue_staff: { Args: { target_queue_id: string }; Returns: boolean }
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