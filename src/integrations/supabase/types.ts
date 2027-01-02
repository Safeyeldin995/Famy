export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      addresses: {
        Row: {
          access_notes: string | null;
          apartment: string | null;
          area: string | null;
          building: string | null;
          city: string;
          compound: string | null;
          country: string;
          created_at: string;
          custom_label: string | null;
          floor: string | null;
          id: string;
          is_default: boolean;
          label: string;
          landmark: string | null;
          lat: number | null;
          line1: string;
          line2: string | null;
          lng: number | null;
          street: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          access_notes?: string | null;
          apartment?: string | null;
          area?: string | null;
          building?: string | null;
          city: string;
          compound?: string | null;
          country?: string;
          created_at?: string;
          custom_label?: string | null;
          floor?: string | null;
          id?: string;
          is_default?: boolean;
          label?: string;
          landmark?: string | null;
          lat?: number | null;
          line1: string;
          line2?: string | null;
          lng?: number | null;
          street?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          access_notes?: string | null;
          apartment?: string | null;
          area?: string | null;
          building?: string | null;
          city?: string;
          compound?: string | null;
          country?: string;
          created_at?: string;
          custom_label?: string | null;
          floor?: string | null;
          id?: string;
          is_default?: boolean;
          label?: string;
          landmark?: string | null;
          lat?: number | null;
          line1?: string;
          line2?: string | null;
          lng?: number | null;
          street?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      apple_sign_in_tokens: {
        Row: {
          client_id: string;
          created_at: string;
          refresh_token: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          client_id: string;
          created_at?: string;
          refresh_token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          client_id?: string;
          created_at?: string;
          refresh_token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_role: string | null;
          booking_id: string | null;
          correlation_id: string | null;
          created_at: string;
          diff: Json | null;
          entity: string;
          entity_id: string | null;
          id: string;
          ip_address: unknown;
          new_values: Json | null;
          old_values: Json | null;
          reason: string | null;
          user_agent: string | null;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_role?: string | null;
          booking_id?: string | null;
          correlation_id?: string | null;
          created_at?: string;
          diff?: Json | null;
          entity: string;
          entity_id?: string | null;
          id?: string;
          ip_address?: unknown;
          new_values?: Json | null;
          old_values?: Json | null;
          reason?: string | null;
          user_agent?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_role?: string | null;
          booking_id?: string | null;
          correlation_id?: string | null;
          created_at?: string;
          diff?: Json | null;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          ip_address?: unknown;
          new_values?: Json | null;
          old_values?: Json | null;
          reason?: string | null;
          user_agent?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      availability_exceptions: {
        Row: {
          created_at: string;
          date: string;
          end_date: string | null;
          end_time: string | null;
          id: string;
          is_blocked: boolean;
          provider_id: string;
          reason: string | null;
          start_time: string | null;
        };
        Insert: {
          created_at?: string;
          date: string;
          end_date?: string | null;
          end_time?: string | null;
          id?: string;
          is_blocked?: boolean;
          provider_id: string;
          reason?: string | null;
          start_time?: string | null;
        };
        Update: {
          created_at?: string;
          date?: string;
          end_date?: string | null;
          end_time?: string | null;
          id?: string;
          is_blocked?: boolean;
          provider_id?: string;
          reason?: string | null;
          start_time?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "availability_exceptions_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      availability_rules: {
        Row: {
          created_at: string;
          end_time: string;
          id: string;
          provider_id: string;
          start_time: string;
          timezone: string;
          weekday: number;
        };
        Insert: {
          created_at?: string;
          end_time: string;
          id?: string;
          provider_id: string;
          start_time: string;
          timezone?: string;
          weekday: number;
        };
        Update: {
          created_at?: string;
          end_time?: string;
          id?: string;
          provider_id?: string;
          start_time?: string;
          timezone?: string;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: "availability_rules_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_cancellations: {
        Row: {
          booking_id: string;
          cancelled_at: string;
          cancelled_by_role: string;
          cancelled_by_user_id: string;
          id: string;
          note: string | null;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason_code: string;
          reason_id: string | null;
          reason_name_ar: string;
          reason_name_en: string;
        };
        Insert: {
          booking_id: string;
          cancelled_at?: string;
          cancelled_by_role: string;
          cancelled_by_user_id: string;
          id?: string;
          note?: string | null;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason_code: string;
          reason_id?: string | null;
          reason_name_ar: string;
          reason_name_en: string;
        };
        Update: {
          booking_id?: string;
          cancelled_at?: string;
          cancelled_by_role?: string;
          cancelled_by_user_id?: string;
          id?: string;
          note?: string | null;
          previous_status?: Database["public"]["Enums"]["booking_status"];
          reason_code?: string;
          reason_id?: string | null;
          reason_name_ar?: string;
          reason_name_en?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_cancellations_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_cancellations_reason_id_fkey";
            columns: ["reason_id"];
            isOneToOne: false;
            referencedRelation: "cancellation_reasons";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_children: {
        Row: {
          allergies: string | null;
          booking_id: string;
          created_at: string;
          date_of_birth: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          family_member_id: string | null;
          full_name: string | null;
          gender: string | null;
          medical_notes: string | null;
          position: number;
          special_needs: boolean;
          special_needs_note: string | null;
        };
        Insert: {
          allergies?: string | null;
          booking_id: string;
          created_at?: string;
          date_of_birth?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          family_member_id?: string | null;
          full_name?: string | null;
          gender?: string | null;
          medical_notes?: string | null;
          position: number;
          special_needs?: boolean;
          special_needs_note?: string | null;
        };
        Update: {
          allergies?: string | null;
          booking_id?: string;
          created_at?: string;
          date_of_birth?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          family_member_id?: string | null;
          full_name?: string | null;
          gender?: string | null;
          medical_notes?: string | null;
          position?: number;
          special_needs?: boolean;
          special_needs_note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_children_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_children_family_member_id_fkey";
            columns: ["family_member_id"];
            isOneToOne: false;
            referencedRelation: "family_members";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_family_member_snapshots: {
        Row: {
          access_notes: string | null;
          allergies: string | null;
          booking_id: string;
          created_at: string;
          date_of_birth: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          family_member_id: string | null;
          full_name: string;
          gender: string | null;
          medical_notes: string | null;
          phone: string | null;
          relationship: string;
          relationship_other: string | null;
        };
        Insert: {
          access_notes?: string | null;
          allergies?: string | null;
          booking_id: string;
          created_at?: string;
          date_of_birth?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          family_member_id?: string | null;
          full_name: string;
          gender?: string | null;
          medical_notes?: string | null;
          phone?: string | null;
          relationship: string;
          relationship_other?: string | null;
        };
        Update: {
          access_notes?: string | null;
          allergies?: string | null;
          booking_id?: string;
          created_at?: string;
          date_of_birth?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          family_member_id?: string | null;
          full_name?: string;
          gender?: string | null;
          medical_notes?: string | null;
          phone?: string | null;
          relationship?: string;
          relationship_other?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_family_member_snapshots_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_family_member_snapshots_family_member_id_fkey";
            columns: ["family_member_id"];
            isOneToOne: false;
            referencedRelation: "family_members";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_locations: {
        Row: {
          access_notes: string | null;
          address_id: string | null;
          apartment: string | null;
          area: string | null;
          booking_id: string;
          building: string | null;
          city: string;
          compound: string | null;
          created_at: string;
          custom_label: string | null;
          floor: string | null;
          label: string;
          landmark: string | null;
          lat: number;
          lng: number;
          street: string | null;
          travel_fee: number | null;
          zone_id: string | null;
          zone_name_ar: string | null;
          zone_name_en: string | null;
        };
        Insert: {
          access_notes?: string | null;
          address_id?: string | null;
          apartment?: string | null;
          area?: string | null;
          booking_id: string;
          building?: string | null;
          city: string;
          compound?: string | null;
          created_at?: string;
          custom_label?: string | null;
          floor?: string | null;
          label: string;
          landmark?: string | null;
          lat: number;
          lng: number;
          street?: string | null;
          travel_fee?: number | null;
          zone_id?: string | null;
          zone_name_ar?: string | null;
          zone_name_en?: string | null;
        };
        Update: {
          access_notes?: string | null;
          address_id?: string | null;
          apartment?: string | null;
          area?: string | null;
          booking_id?: string;
          building?: string | null;
          city?: string;
          compound?: string | null;
          created_at?: string;
          custom_label?: string | null;
          floor?: string | null;
          label?: string;
          landmark?: string | null;
          lat?: number;
          lng?: number;
          street?: string | null;
          travel_fee?: number | null;
          zone_id?: string | null;
          zone_name_ar?: string | null;
          zone_name_en?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_locations_address_id_fkey";
            columns: ["address_id"];
            isOneToOne: false;
            referencedRelation: "addresses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_locations_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_locations_zone_id_fkey";
            columns: ["zone_id"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_message_reads: {
        Row: {
          booking_id: string;
          last_read_at: string;
          user_id: string;
        };
        Insert: {
          booking_id: string;
          last_read_at?: string;
          user_id: string;
        };
        Update: {
          booking_id?: string;
          last_read_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_message_reads_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_reminder_rules: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          lead_minutes: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          lead_minutes: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          lead_minutes?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      booking_reminders: {
        Row: {
          booking_id: string;
          created_at: string;
          id: string;
          notification_id: string | null;
          recipient_user_id: string;
          rule_id: string;
          scheduled_for: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          booking_id: string;
          created_at?: string;
          id?: string;
          notification_id?: string | null;
          recipient_user_id: string;
          rule_id: string;
          scheduled_for: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          booking_id?: string;
          created_at?: string;
          id?: string;
          notification_id?: string | null;
          recipient_user_id?: string;
          rule_id?: string;
          scheduled_for?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_reminders_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_reminders_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "notifications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_reminders_rule_id_fkey";
            columns: ["rule_id"];
            isOneToOne: false;
            referencedRelation: "booking_reminder_rules";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_requirement_selections: {
        Row: {
          booking_id: string;
          chosen_by: string;
          created_at: string;
          extra_fee: number;
          fulfillment_mode: string;
          id: string;
          name_ar: string;
          name_en: string;
          requirement_code: string;
          requirement_id: string | null;
        };
        Insert: {
          booking_id: string;
          chosen_by: string;
          created_at?: string;
          extra_fee?: number;
          fulfillment_mode: string;
          id?: string;
          name_ar: string;
          name_en: string;
          requirement_code: string;
          requirement_id?: string | null;
        };
        Update: {
          booking_id?: string;
          chosen_by?: string;
          created_at?: string;
          extra_fee?: number;
          fulfillment_mode?: string;
          id?: string;
          name_ar?: string;
          name_en?: string;
          requirement_code?: string;
          requirement_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "booking_requirement_selections_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_requirement_selections_requirement_id_fkey";
            columns: ["requirement_id"];
            isOneToOne: false;
            referencedRelation: "service_requirements";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_reschedule_requests: {
        Row: {
          booking_id: string;
          created_at: string;
          id: string;
          original_end_at: string;
          original_start_at: string;
          proposed_end_at: string;
          proposed_start_at: string;
          request_reason: string | null;
          requested_at: string;
          requested_by: string;
          responded_at: string | null;
          responded_by: string | null;
          responds_to_id: string | null;
          response_reason: string | null;
          status: string;
        };
        Insert: {
          booking_id: string;
          created_at?: string;
          id?: string;
          original_end_at: string;
          original_start_at: string;
          proposed_end_at: string;
          proposed_start_at: string;
          request_reason?: string | null;
          requested_at?: string;
          requested_by: string;
          responded_at?: string | null;
          responded_by?: string | null;
          responds_to_id?: string | null;
          response_reason?: string | null;
          status?: string;
        };
        Update: {
          booking_id?: string;
          created_at?: string;
          id?: string;
          original_end_at?: string;
          original_start_at?: string;
          proposed_end_at?: string;
          proposed_start_at?: string;
          request_reason?: string | null;
          requested_at?: string;
          requested_by?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          responds_to_id?: string | null;
          response_reason?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_reschedule_requests_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_reschedule_requests_responds_to_id_fkey";
            columns: ["responds_to_id"];
            isOneToOne: false;
            referencedRelation: "booking_reschedule_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_status_history: {
        Row: {
          booking_id: string;
          changed_by: string | null;
          created_at: string;
          from_status: Database["public"]["Enums"]["booking_status"] | null;
          id: string;
          reason: string | null;
          to_status: Database["public"]["Enums"]["booking_status"];
        };
        Insert: {
          booking_id: string;
          changed_by?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["booking_status"] | null;
          id?: string;
          reason?: string | null;
          to_status: Database["public"]["Enums"]["booking_status"];
        };
        Update: {
          booking_id?: string;
          changed_by?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["booking_status"] | null;
          id?: string;
          reason?: string | null;
          to_status?: Database["public"]["Enums"]["booking_status"];
        };
        Relationships: [
          {
            foreignKeyName: "booking_status_history_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      bookings: {
        Row: {
          babysitting_details: Json | null;
          caregiver_gender_preference: string | null;
          elder_care_details: Json | null;
          child_count: number;
          extra_child_price_per_hour: number;
          address_id: string | null;
          arrival_confirmed_at: string | null;
          arrival_confirmed_by: string | null;
          session_started_at: string | null;
          session_ended_at: string | null;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          completed_at: string | null;
          completion_requested_at: string | null;
          coupon_id: string | null;
          created_at: string;
          currency: string;
          customer_id: string;
          deleted_at: string | null;
          dispute_reason: string | null;
          dispute_resolved_at: string | null;
          dispute_resolved_by: string | null;
          disputed_at: string | null;
          end_at: string;
          family_member_id: string | null;
          id: string;
          idempotency_key: string | null;
          no_show_party: string | null;
          no_show_reason: string | null;
          no_show_reported_by: string | null;
          notes: string | null;
          payment_id: string | null;
          price_discount: number;
          price_extras_total: number;
          price_platform_fee: number;
          price_subtotal: number;
          price_total: number;
          carried_fees_amount: number;
          price_travel_fee: number;
          price_vat: number;
          price_commission_percent: number | null;
          price_commission_amount: number | null;
          price_provider_net: number | null;
          promo_code: string | null;
          promo_code_id: string | null;
          promo_description_ar: string | null;
          promo_description_en: string | null;
          promo_discount_type: string | null;
          promo_discount_value: number | null;
          provider_id: string;
          request_fingerprint: string | null;
          requirement_selections: Json;
          service_mode: string;
          service_id: string;
          session_duration_min: number | null;
          start_at: string;
          supervision_mode: string | null;
          status: Database["public"]["Enums"]["booking_status"];
          status_changed_at: string | null;
          status_changed_by: string | null;
          teaching_capability_id: string | null;
          teaching_curriculum_code: string | null;
          teaching_curriculum_name_ar: string | null;
          teaching_curriculum_name_en: string | null;
          teaching_level_code: string | null;
          teaching_level_name_ar: string | null;
          teaching_level_name_en: string | null;
          teaching_subject_code: string | null;
          teaching_subject_name_ar: string | null;
          teaching_subject_name_en: string | null;
          updated_at: string;
        };
        Insert: {
          babysitting_details?: Json | null;
          caregiver_gender_preference?: string | null;
          elder_care_details?: Json | null;
          child_count?: number;
          extra_child_price_per_hour?: number;
          address_id?: string | null;
          arrival_confirmed_at?: string | null;
          arrival_confirmed_by?: string | null;
          session_started_at?: string | null;
          session_ended_at?: string | null;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          completion_requested_at?: string | null;
          coupon_id?: string | null;
          created_at?: string;
          currency?: string;
          customer_id: string;
          deleted_at?: string | null;
          dispute_reason?: string | null;
          dispute_resolved_at?: string | null;
          dispute_resolved_by?: string | null;
          disputed_at?: string | null;
          end_at: string;
          family_member_id?: string | null;
          id?: string;
          idempotency_key?: string | null;
          no_show_party?: string | null;
          no_show_reason?: string | null;
          no_show_reported_by?: string | null;
          notes?: string | null;
          payment_id?: string | null;
          price_discount?: number;
          price_extras_total?: number;
          price_platform_fee?: number;
          price_subtotal?: number;
          price_total?: number;
          carried_fees_amount?: number;
          price_travel_fee?: number;
          price_vat?: number;
          price_commission_percent?: number | null;
          price_commission_amount?: number | null;
          price_provider_net?: number | null;
          promo_code?: string | null;
          promo_code_id?: string | null;
          promo_description_ar?: string | null;
          promo_description_en?: string | null;
          promo_discount_type?: string | null;
          promo_discount_value?: number | null;
          provider_id: string;
          request_fingerprint?: string | null;
          requirement_selections?: Json;
          service_id: string;
          session_duration_min?: number | null;
          start_at: string;
          supervision_mode?: string | null;
          status?: Database["public"]["Enums"]["booking_status"];
          status_changed_at?: string | null;
          status_changed_by?: string | null;
          teaching_capability_id?: string | null;
          teaching_curriculum_code?: string | null;
          teaching_curriculum_name_ar?: string | null;
          teaching_curriculum_name_en?: string | null;
          teaching_level_code?: string | null;
          teaching_level_name_ar?: string | null;
          teaching_level_name_en?: string | null;
          teaching_subject_code?: string | null;
          teaching_subject_name_ar?: string | null;
          teaching_subject_name_en?: string | null;
          updated_at?: string;
        };
        Update: {
          babysitting_details?: Json | null;
          caregiver_gender_preference?: string | null;
          elder_care_details?: Json | null;
          child_count?: number;
          extra_child_price_per_hour?: number;
          address_id?: string | null;
          arrival_confirmed_at?: string | null;
          arrival_confirmed_by?: string | null;
          session_started_at?: string | null;
          session_ended_at?: string | null;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          completion_requested_at?: string | null;
          coupon_id?: string | null;
          created_at?: string;
          currency?: string;
          customer_id?: string;
          deleted_at?: string | null;
          dispute_reason?: string | null;
          dispute_resolved_at?: string | null;
          dispute_resolved_by?: string | null;
          disputed_at?: string | null;
          end_at?: string;
          family_member_id?: string | null;
          id?: string;
          idempotency_key?: string | null;
          no_show_party?: string | null;
          no_show_reason?: string | null;
          no_show_reported_by?: string | null;
          notes?: string | null;
          payment_id?: string | null;
          price_discount?: number;
          price_extras_total?: number;
          price_platform_fee?: number;
          price_subtotal?: number;
          price_total?: number;
          carried_fees_amount?: number;
          price_travel_fee?: number;
          price_vat?: number;
          price_commission_percent?: number | null;
          price_commission_amount?: number | null;
          price_provider_net?: number | null;
          promo_code?: string | null;
          promo_code_id?: string | null;
          promo_description_ar?: string | null;
          promo_description_en?: string | null;
          promo_discount_type?: string | null;
          promo_discount_value?: number | null;
          provider_id?: string;
          request_fingerprint?: string | null;
          requirement_selections?: Json;
          service_id?: string;
          session_duration_min?: number | null;
          start_at?: string;
          supervision_mode?: string | null;
          status?: Database["public"]["Enums"]["booking_status"];
          status_changed_at?: string | null;
          status_changed_by?: string | null;
          teaching_capability_id?: string | null;
          teaching_curriculum_code?: string | null;
          teaching_curriculum_name_ar?: string | null;
          teaching_curriculum_name_en?: string | null;
          teaching_level_code?: string | null;
          teaching_level_name_ar?: string | null;
          teaching_level_name_en?: string | null;
          teaching_subject_code?: string | null;
          teaching_subject_name_ar?: string | null;
          teaching_subject_name_en?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_address_id_fkey";
            columns: ["address_id"];
            isOneToOne: false;
            referencedRelation: "addresses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_family_member_id_fkey";
            columns: ["family_member_id"];
            isOneToOne: false;
            referencedRelation: "family_members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "promo_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_teaching_capability_id_fkey";
            columns: ["teaching_capability_id"];
            isOneToOne: false;
            referencedRelation: "provider_teaching_capabilities";
            referencedColumns: ["id"];
          },
        ];
      };
      cancellation_reasons: {
        Row: {
          actor_type: string;
          applicable_statuses: Database["public"]["Enums"]["booking_status"][];
          code: string;
          created_at: string;
          description_ar: string | null;
          description_en: string | null;
          display_order: number;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_en: string;
          requires_note: boolean;
          updated_at: string;
        };
        Insert: {
          actor_type: string;
          applicable_statuses?: Database["public"]["Enums"]["booking_status"][];
          code: string;
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          display_order?: number;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_en: string;
          requires_note?: boolean;
          updated_at?: string;
        };
        Update: {
          actor_type?: string;
          applicable_statuses?: Database["public"]["Enums"]["booking_status"][];
          code?: string;
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          display_order?: number;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          requires_note?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          created_at: string;
          description_ar: string | null;
          description_en: string | null;
          icon: string | null;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_en: string;
          online_allowed: boolean;
          parent_id: string | null;
          slug: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          icon?: string | null;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_en: string;
          online_allowed?: boolean;
          parent_id?: string | null;
          slug: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          icon?: string | null;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          online_allowed?: boolean;
          parent_id?: string | null;
          slug?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      child_age_groups: {
        Row: {
          code: string;
          created_at: string;
          is_active: boolean;
          max_months: number;
          min_months: number;
          name_ar: string;
          name_en: string;
          sort_order: number;
        };
        Insert: {
          code: string;
          created_at?: string;
          is_active?: boolean;
          max_months: number;
          min_months: number;
          name_ar: string;
          name_en: string;
          sort_order: number;
        };
        Update: {
          code?: string;
          created_at?: string;
          is_active?: boolean;
          max_months?: number;
          min_months?: number;
          name_ar?: string;
          name_en?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      conversations: {
        Row: {
          booking_id: string;
          created_at: string;
          customer_id: string;
          id: string;
          provider_user_id: string;
          updated_at: string;
        };
        Insert: {
          booking_id: string;
          created_at?: string;
          customer_id: string;
          id?: string;
          provider_user_id: string;
          updated_at?: string;
        };
        Update: {
          booking_id?: string;
          created_at?: string;
          customer_id?: string;
          id?: string;
          provider_user_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversations_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      coupon_redemptions: {
        Row: {
          booking_id: string | null;
          coupon_id: string;
          id: string;
          redeemed_at: string;
          user_id: string;
        };
        Insert: {
          booking_id?: string | null;
          coupon_id: string;
          id?: string;
          redeemed_at?: string;
          user_id: string;
        };
        Update: {
          booking_id?: string | null;
          coupon_id?: string;
          id?: string;
          redeemed_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
        ];
      };
      coupons: {
        Row: {
          code: string;
          created_at: string;
          expires_at: string | null;
          id: string;
          is_active: boolean;
          max_uses: number | null;
          min_total: number;
          type: Database["public"]["Enums"]["coupon_type"];
          uses_count: number;
          value: number;
        };
        Insert: {
          code: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          max_uses?: number | null;
          min_total?: number;
          type: Database["public"]["Enums"]["coupon_type"];
          uses_count?: number;
          value: number;
        };
        Update: {
          code?: string;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          max_uses?: number | null;
          min_total?: number;
          type?: Database["public"]["Enums"]["coupon_type"];
          uses_count?: number;
          value?: number;
        };
        Relationships: [];
      };
      disputes: {
        Row: {
          admin_notes: string | null;
          booking_id: string;
          created_at: string;
          description: string;
          evidence_paths: string[];
          id: string;
          opened_by: string;
          opened_by_role: string;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason: string;
          resolved_at: string | null;
          resolved_by: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          admin_notes?: string | null;
          booking_id: string;
          created_at?: string;
          description: string;
          evidence_paths?: string[];
          id?: string;
          opened_by: string;
          opened_by_role: string;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          admin_notes?: string | null;
          booking_id?: string;
          created_at?: string;
          description?: string;
          evidence_paths?: string[];
          id?: string;
          opened_by?: string;
          opened_by_role?: string;
          previous_status?: Database["public"]["Enums"]["booking_status"];
          reason?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "disputes_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      error_logs: {
        Row: {
          context_label: string | null;
          context_route: string | null;
          created_at: string;
          id: string;
          message_safe: string;
          source: string;
        };
        Insert: {
          context_label?: string | null;
          context_route?: string | null;
          created_at?: string;
          id?: string;
          message_safe: string;
          source: string;
        };
        Update: {
          context_label?: string | null;
          context_route?: string | null;
          created_at?: string;
          id?: string;
          message_safe?: string;
          source?: string;
        };
        Relationships: [];
      };
      error_log_rate_limits: {
        Row: {
          rate_key: string;
          request_count: number;
          window_start: string;
        };
        Insert: {
          rate_key: string;
          request_count?: number;
          window_start: string;
        };
        Update: {
          rate_key?: string;
          request_count?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      otp_send_attempts: {
        Row: {
          created_at: string;
          id: string;
          ip_hash: string | null;
          phone_hash: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          ip_hash?: string | null;
          phone_hash: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          ip_hash?: string | null;
          phone_hash?: string;
        };
        Relationships: [];
      };
      customer_education_profiles: {
        Row: {
          created_at: string;
          customer_id: string;
          education_curriculum_id: string | null;
          education_level_id: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          customer_id: string;
          education_curriculum_id?: string | null;
          education_level_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          customer_id?: string;
          education_curriculum_id?: string | null;
          education_level_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_education_profiles_education_curriculum_id_fkey";
            columns: ["education_curriculum_id"];
            isOneToOne: false;
            referencedRelation: "teaching_curricula";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_education_profiles_education_level_id_fkey";
            columns: ["education_level_id"];
            isOneToOne: false;
            referencedRelation: "teaching_levels";
            referencedColumns: ["id"];
          },
        ];
      };
      family_members: {
        Row: {
          access_notes: string | null;
          allergies: string | null;
          clinical_health_consent_at: string | null;
          created_at: string;
          customer_id: string;
          date_of_birth: string;
          date_of_birth_is_estimated: boolean;
          education_curriculum_id: string | null;
          education_level_id: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          full_name: string;
          gender: string | null;
          id: string;
          is_active: boolean;
          medical_notes: string | null;
          phone: string | null;
          relationship: string;
          relationship_other: string | null;
          updated_at: string;
        };
        Insert: {
          access_notes?: string | null;
          allergies?: string | null;
          clinical_health_consent_at?: string | null;
          created_at?: string;
          customer_id: string;
          date_of_birth: string;
          date_of_birth_is_estimated?: boolean;
          education_curriculum_id?: string | null;
          education_level_id?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          full_name: string;
          gender?: string | null;
          id?: string;
          is_active?: boolean;
          medical_notes?: string | null;
          phone?: string | null;
          relationship: string;
          relationship_other?: string | null;
          updated_at?: string;
        };
        Update: {
          access_notes?: string | null;
          allergies?: string | null;
          clinical_health_consent_at?: string | null;
          created_at?: string;
          customer_id?: string;
          date_of_birth?: string;
          date_of_birth_is_estimated?: boolean;
          education_curriculum_id?: string | null;
          education_level_id?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          full_name?: string;
          gender?: string | null;
          id?: string;
          is_active?: boolean;
          medical_notes?: string | null;
          phone?: string | null;
          relationship?: string;
          relationship_other?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "family_members_education_curriculum_id_fkey";
            columns: ["education_curriculum_id"];
            isOneToOne: false;
            referencedRelation: "teaching_curricula";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "family_members_education_level_id_fkey";
            columns: ["education_level_id"];
            isOneToOne: false;
            referencedRelation: "teaching_levels";
            referencedColumns: ["id"];
          },
        ];
      };
      favorites: {
        Row: {
          created_at: string;
          id: string;
          provider_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          provider_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          provider_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "favorites_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          body: string;
          conversation_id: string;
          created_at: string;
          id: string;
          message_type: string;
          sender_id: string | null;
          sender_role: string;
          system_key: string | null;
        };
        Insert: {
          body: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          message_type?: string;
          sender_id?: string | null;
          sender_role: string;
          system_key?: string | null;
        };
        Update: {
          body?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          message_type?: string;
          sender_id?: string | null;
          sender_role?: string;
          system_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      no_show_reports: {
        Row: {
          admin_notes: string | null;
          booking_id: string;
          created_at: string;
          evidence_paths: string[];
          id: string;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason: string;
          reported_by: string;
          reported_party: string;
          reporter_role: string;
          resolved_at: string | null;
          resolved_by: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          admin_notes?: string | null;
          booking_id: string;
          created_at?: string;
          evidence_paths?: string[];
          id?: string;
          previous_status: Database["public"]["Enums"]["booking_status"];
          reason: string;
          reported_by: string;
          reported_party: string;
          reporter_role: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          admin_notes?: string | null;
          booking_id?: string;
          created_at?: string;
          evidence_paths?: string[];
          id?: string;
          previous_status?: Database["public"]["Enums"]["booking_status"];
          reason?: string;
          reported_by?: string;
          reported_party?: string;
          reporter_role?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "no_show_reports_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_campaigns: {
        Row: {
          body_ar: string;
          body_en: string;
          channel_push: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          recipient_count: number | null;
          scheduled_for: string | null;
          sent_at: string | null;
          status: string;
          target: string;
          title_ar: string;
          title_en: string;
          updated_at: string;
        };
        Insert: {
          body_ar: string;
          body_en: string;
          channel_push?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          recipient_count?: number | null;
          scheduled_for?: string | null;
          sent_at?: string | null;
          status?: string;
          target: string;
          title_ar: string;
          title_en: string;
          updated_at?: string;
        };
        Update: {
          body_ar?: string;
          body_en?: string;
          channel_push?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          recipient_count?: number | null;
          scheduled_for?: string | null;
          sent_at?: string | null;
          status?: string;
          target?: string;
          title_ar?: string;
          title_en?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_outbox: {
        Row: {
          attempts: number;
          created_at: string;
          id: string;
          idempotency_key: string;
          last_error_safe: string | null;
          next_attempt_at: string;
          notification_id: string;
          processed_at: string | null;
          processing_started_at: string | null;
          recipient_user_id: string;
          status: string;
        };
        Insert: {
          attempts?: number;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          last_error_safe?: string | null;
          next_attempt_at?: string;
          notification_id: string;
          processed_at?: string | null;
          processing_started_at?: string | null;
          recipient_user_id: string;
          status?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          last_error_safe?: string | null;
          next_attempt_at?: string;
          notification_id?: string;
          processed_at?: string | null;
          processing_started_at?: string | null;
          recipient_user_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_outbox_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "notifications";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_preferences: {
        Row: {
          booking_email: boolean;
          booking_push: boolean;
          campaign_in_app: boolean;
          campaign_push: boolean;
          chat_push: boolean;
          provider_email: boolean;
          reminder_email: boolean;
          reminder_push: boolean;
          support_push: boolean;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          booking_email?: boolean;
          booking_push?: boolean;
          campaign_in_app?: boolean;
          campaign_push?: boolean;
          chat_push?: boolean;
          provider_email?: boolean;
          reminder_email?: boolean;
          reminder_push?: boolean;
          support_push?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          booking_email?: boolean;
          booking_push?: boolean;
          campaign_in_app?: boolean;
          campaign_push?: boolean;
          chat_push?: boolean;
          provider_email?: boolean;
          reminder_email?: boolean;
          reminder_push?: boolean;
          support_push?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          body: string | null;
          body_ar: string | null;
          body_en: string | null;
          booking_id: string | null;
          campaign_id: string | null;
          category: string;
          channel: Database["public"]["Enums"]["notification_channel"];
          created_at: string;
          deep_link: string | null;
          id: string;
          payload: Json;
          read_at: string | null;
          title: string;
          title_ar: string | null;
          title_en: string | null;
          type: string;
          user_id: string;
        };
        Insert: {
          body?: string | null;
          body_ar?: string | null;
          body_en?: string | null;
          booking_id?: string | null;
          campaign_id?: string | null;
          category?: string;
          channel?: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          deep_link?: string | null;
          id?: string;
          payload?: Json;
          read_at?: string | null;
          title: string;
          title_ar?: string | null;
          title_en?: string | null;
          type: string;
          user_id: string;
        };
        Update: {
          body?: string | null;
          body_ar?: string | null;
          body_en?: string | null;
          booking_id?: string | null;
          campaign_id?: string | null;
          category?: string;
          channel?: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          deep_link?: string | null;
          id?: string;
          payload?: Json;
          read_at?: string | null;
          title?: string;
          title_ar?: string | null;
          title_en?: string | null;
          type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "notification_campaigns";
            referencedColumns: ["id"];
          },
        ];
      };
      otp_verifications: {
        Row: {
          attempts: number;
          created_at: string;
          expires_at: string;
          id: string;
          ip_address: string | null;
          otp_hash: string;
          phone: string;
          purpose: Database["public"]["Enums"]["otp_purpose"];
          request_id: string | null;
          used_at: string | null;
          user_agent: string | null;
        };
        Insert: {
          attempts?: number;
          created_at?: string;
          expires_at: string;
          id?: string;
          ip_address?: string | null;
          otp_hash: string;
          phone: string;
          purpose: Database["public"]["Enums"]["otp_purpose"];
          request_id?: string | null;
          used_at?: string | null;
          user_agent?: string | null;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          expires_at?: string;
          id?: string;
          ip_address?: string | null;
          otp_hash?: string;
          phone?: string;
          purpose?: Database["public"]["Enums"]["otp_purpose"];
          request_id?: string | null;
          used_at?: string | null;
          user_agent?: string | null;
        };
        Relationships: [];
      };
      password_setup_authorizations: {
        Row: {
          consumed_at: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          phone: string;
          purpose: Database["public"]["Enums"]["otp_purpose"];
          signup_role: string | null;
          user_id: string;
        };
        Insert: {
          consumed_at?: string | null;
          created_at?: string;
          expires_at: string;
          id?: string;
          phone: string;
          purpose: Database["public"]["Enums"]["otp_purpose"];
          signup_role?: string | null;
          user_id: string;
        };
        Update: {
          consumed_at?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          phone?: string;
          purpose?: Database["public"]["Enums"]["otp_purpose"];
          signup_role?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      payment_methods: {
        Row: {
          code: string;
          created_at: string;
          display_order: number;
          id: string;
          instructions_ar: string | null;
          instructions_en: string | null;
          is_active: boolean;
          is_default: boolean;
          method_type: string;
          name_ar: string;
          name_en: string;
          public_config: Json;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          display_order?: number;
          id?: string;
          instructions_ar?: string | null;
          instructions_en?: string | null;
          is_active?: boolean;
          is_default?: boolean;
          method_type: string;
          name_ar: string;
          name_en: string;
          public_config?: Json;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          display_order?: number;
          id?: string;
          instructions_ar?: string | null;
          instructions_en?: string | null;
          is_active?: boolean;
          is_default?: boolean;
          method_type?: string;
          name_ar?: string;
          name_en?: string;
          public_config?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount: number;
          booking_id: string;
          captured_at: string | null;
          created_at: string;
          currency: string;
          customer_id: string;
          id: string;
          metadata: Json;
          method: Database["public"]["Enums"]["payment_method"] | null;
          needs_admin_review: boolean;
          payment_method_code: string | null;
          payment_method_id: string | null;
          payment_method_name_ar: string | null;
          payment_method_name_en: string | null;
          payment_method_snapshot: Json;
          payment_method_type: string | null;
          proof_path: string | null;
          proof_uploaded_at: string | null;
          provider_ref: string | null;
          rejection_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["payment_status"];
          updated_at: string;
        };
        Insert: {
          amount: number;
          booking_id: string;
          captured_at?: string | null;
          created_at?: string;
          currency?: string;
          customer_id: string;
          id?: string;
          metadata?: Json;
          method?: Database["public"]["Enums"]["payment_method"] | null;
          needs_admin_review?: boolean;
          payment_method_code?: string | null;
          payment_method_id?: string | null;
          payment_method_name_ar?: string | null;
          payment_method_name_en?: string | null;
          payment_method_snapshot?: Json;
          payment_method_type?: string | null;
          proof_path?: string | null;
          proof_uploaded_at?: string | null;
          provider_ref?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          captured_at?: string | null;
          created_at?: string;
          currency?: string;
          customer_id?: string;
          id?: string;
          metadata?: Json;
          method?: Database["public"]["Enums"]["payment_method"] | null;
          needs_admin_review?: boolean;
          payment_method_code?: string | null;
          payment_method_id?: string | null;
          payment_method_name_ar?: string | null;
          payment_method_name_en?: string | null;
          payment_method_snapshot?: Json;
          payment_method_type?: string | null;
          proof_path?: string | null;
          proof_uploaded_at?: string | null;
          provider_ref?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_payment_method_id_fkey";
            columns: ["payment_method_id"];
            isOneToOne: false;
            referencedRelation: "payment_methods";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          avatar_style: string | null;
          created_at: string;
          deleted_at: string | null;
          email: string | null;
          full_name: string | null;
          governorate: string | null;
          id: string;
          is_suspended: boolean;
          locale: string;
          phone: string | null;
          phone_verified: boolean;
          phone_verified_at: string | null;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          avatar_style?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          email?: string | null;
          full_name?: string | null;
          governorate?: string | null;
          id: string;
          is_suspended?: boolean;
          locale?: string;
          phone?: string | null;
          phone_verified?: boolean;
          phone_verified_at?: string | null;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          avatar_style?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          email?: string | null;
          full_name?: string | null;
          governorate?: string | null;
          id?: string;
          is_suspended?: boolean;
          locale?: string;
          phone?: string | null;
          phone_verified?: boolean;
          phone_verified_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      promo_code_categories: {
        Row: {
          category_id: string;
          promo_code_id: string;
        };
        Insert: {
          category_id: string;
          promo_code_id: string;
        };
        Update: {
          category_id?: string;
          promo_code_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promo_code_categories_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promo_code_categories_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "promo_codes";
            referencedColumns: ["id"];
          },
        ];
      };
      promo_code_redemptions: {
        Row: {
          booking_id: string;
          customer_id: string;
          discount_amount: number;
          id: string;
          promo_code_id: string;
          redeemed_at: string;
        };
        Insert: {
          booking_id: string;
          customer_id: string;
          discount_amount: number;
          id?: string;
          promo_code_id: string;
          redeemed_at?: string;
        };
        Update: {
          booking_id?: string;
          customer_id?: string;
          discount_amount?: number;
          id?: string;
          promo_code_id?: string;
          redeemed_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promo_code_redemptions_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promo_code_redemptions_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "promo_codes";
            referencedColumns: ["id"];
          },
        ];
      };
      promo_code_services: {
        Row: {
          promo_code_id: string;
          service_id: string;
        };
        Insert: {
          promo_code_id: string;
          service_id: string;
        };
        Update: {
          promo_code_id?: string;
          service_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promo_code_services_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "promo_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promo_code_services_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
        ];
      };
      promo_codes: {
        Row: {
          applicable_mode: string;
          applicable_scope: string;
          code: string;
          created_at: string;
          created_by: string | null;
          description_ar: string | null;
          description_en: string | null;
          discount_type: string;
          discount_value: number;
          expires_at: string | null;
          first_booking_only: boolean;
          id: string;
          is_active: boolean;
          is_featured: boolean;
          maximum_discount: number | null;
          minimum_booking_amount: number;
          starts_at: string | null;
          total_usage_limit: number | null;
          updated_at: string;
          usage_count: number;
          usage_limit_per_customer: number | null;
        };
        Insert: {
          applicable_mode?: string;
          applicable_scope?: string;
          code: string;
          created_at?: string;
          created_by?: string | null;
          description_ar?: string | null;
          description_en?: string | null;
          discount_type: string;
          discount_value: number;
          expires_at?: string | null;
          first_booking_only?: boolean;
          id?: string;
          is_active?: boolean;
          is_featured?: boolean;
          maximum_discount?: number | null;
          minimum_booking_amount?: number;
          starts_at?: string | null;
          total_usage_limit?: number | null;
          updated_at?: string;
          usage_count?: number;
          usage_limit_per_customer?: number | null;
        };
        Update: {
          applicable_mode?: string;
          applicable_scope?: string;
          code?: string;
          created_at?: string;
          created_by?: string | null;
          description_ar?: string | null;
          description_en?: string | null;
          discount_type?: string;
          discount_value?: number;
          expires_at?: string | null;
          first_booking_only?: boolean;
          id?: string;
          is_active?: boolean;
          is_featured?: boolean;
          maximum_discount?: number | null;
          minimum_booking_amount?: number;
          starts_at?: string | null;
          total_usage_limit?: number | null;
          updated_at?: string;
          usage_count?: number;
          usage_limit_per_customer?: number | null;
        };
        Relationships: [];
      };
      provider_admin_internal_notes: {
        Row: {
          provider_id: string;
          review_notes_internal: string | null;
          updated_at: string;
        };
        Insert: {
          provider_id: string;
          review_notes_internal?: string | null;
          updated_at?: string;
        };
        Update: {
          provider_id?: string;
          review_notes_internal?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_admin_internal_notes_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: true;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_documents: {
        Row: {
          created_at: string;
          expires_at: string | null;
          id: string;
          notes: string | null;
          provider_id: string;
          rejected_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["verification_status"];
          storage_path: string;
          type: Database["public"]["Enums"]["document_type"];
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          notes?: string | null;
          provider_id: string;
          rejected_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["verification_status"];
          storage_path: string;
          type: Database["public"]["Enums"]["document_type"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          notes?: string | null;
          provider_id?: string;
          rejected_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["verification_status"];
          storage_path?: string;
          type?: Database["public"]["Enums"]["document_type"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_documents_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_incidents: {
        Row: {
          booking_id: string | null;
          created_at: string;
          description: string | null;
          id: string;
          kind: string;
          provider_id: string;
          reported_by: string | null;
          resolution: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          severity: Database["public"]["Enums"]["incident_severity"];
          status: Database["public"]["Enums"]["incident_status"];
          updated_at: string;
        };
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          kind: string;
          provider_id: string;
          reported_by?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          severity?: Database["public"]["Enums"]["incident_severity"];
          status?: Database["public"]["Enums"]["incident_status"];
          updated_at?: string;
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          kind?: string;
          provider_id?: string;
          reported_by?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          severity?: Database["public"]["Enums"]["incident_severity"];
          status?: Database["public"]["Enums"]["incident_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_incidents_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_incidents_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_age_group_capabilities: {
        Row: {
          age_group_code: string;
          created_at: string;
          id: string;
          note: string | null;
          provider_id: string;
          updated_at: string;
          verified_at: string | null;
          verified_by: string | null;
          years_experience: number | null;
        };
        Insert: {
          age_group_code: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          provider_id: string;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
          years_experience?: number | null;
        };
        Update: {
          age_group_code?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          provider_id?: string;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
          years_experience?: number | null;
        };
        Relationships: [];
      };
      provider_onboarding_details: {
        Row: {
          accuracy_confirmed_at: string | null;
          area: string | null;
          child_age_groups: string[];
          created_at: string;
          date_of_birth: string | null;
          first_aid_training: boolean;
          full_address: string | null;
          gender: string | null;
          governorate: string | null;
          newborn_experience: boolean;
          previous_work: string | null;
          provider_id: string;
          updated_at: string;
        };
        Insert: {
          accuracy_confirmed_at?: string | null;
          area?: string | null;
          child_age_groups?: string[];
          created_at?: string;
          date_of_birth?: string | null;
          first_aid_training?: boolean;
          full_address?: string | null;
          gender?: string | null;
          governorate?: string | null;
          newborn_experience?: boolean;
          previous_work?: string | null;
          provider_id: string;
          updated_at?: string;
        };
        Update: {
          accuracy_confirmed_at?: string | null;
          area?: string | null;
          child_age_groups?: string[];
          created_at?: string;
          date_of_birth?: string | null;
          first_aid_training?: boolean;
          full_address?: string | null;
          gender?: string | null;
          governorate?: string | null;
          newborn_experience?: boolean;
          previous_work?: string | null;
          provider_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_onboarding_details_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: true;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_ledger_entries: {
        Row: {
          id: string;
          provider_id: string;
          booking_id: string | null;
          settlement_id: string | null;
          kind: string;
          direction: string;
          amount: number;
          payment_method: string | null;
          reference: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          provider_id: string;
          booking_id?: string | null;
          settlement_id?: string | null;
          kind: string;
          direction: string;
          amount: number;
          payment_method?: string | null;
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          settlement_id?: string | null;
        };
        Relationships: [];
      };
      customer_debts: {
        Row: {
          id: string;
          customer_id: string;
          booking_id: string;
          provider_id: string;
          kind: string;
          amount: number;
          status: string;
          settlement_id: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          resolution_note: string | null;
          carried_booking_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          booking_id: string;
          provider_id: string;
          kind: string;
          amount: number;
          status?: string;
          settlement_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolution_note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          booking_id?: string;
          provider_id?: string;
          kind?: string;
          amount?: number;
          status?: string;
          settlement_id?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolution_note?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      customer_debt_settlements: {
        Row: {
          id: string;
          customer_id: string;
          amount: number;
          currency: string;
          method: string;
          status: string;
          debt_ids: string[];
          instapay_reference: string | null;
          paymob_order_id: number | null;
          paymob_integration_id: number | null;
          paymob_transaction_id: number | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          rejection_reason: string | null;
          needs_refund: boolean;
          refund_reference: string | null;
          proof_path: string | null;
          refund_amount: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          customer_id: string;
          amount: number;
          currency?: string;
          method: string;
          status: string;
          debt_ids: string[];
          instapay_reference?: string | null;
          paymob_order_id?: number | null;
          paymob_integration_id?: number | null;
          paymob_transaction_id?: number | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          rejection_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          customer_id?: string;
          amount?: number;
          currency?: string;
          method?: string;
          status?: string;
          debt_ids?: string[];
          instapay_reference?: string | null;
          paymob_order_id?: number | null;
          paymob_integration_id?: number | null;
          paymob_transaction_id?: number | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          rejection_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      provider_payout_methods: {
        Row: {
          id: string;
          provider_id: string;
          method: string;
          holder_name: string;
          bank_name: string | null;
          account_number: string | null;
          wallet_phone: string | null;
          instapay_address: string | null;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          provider_id: string;
          method: string;
          holder_name: string;
          bank_name?: string | null;
          account_number?: string | null;
          wallet_phone?: string | null;
          instapay_address?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          provider_id?: string;
          method?: string;
          holder_name?: string;
          bank_name?: string | null;
          account_number?: string | null;
          wallet_phone?: string | null;
          instapay_address?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_payout_methods_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_settlements: {
        Row: {
          id: string;
          provider_id: string;
          period_start: string;
          period_end: string;
          amount: number;
          direction: string;
          status: string;
          totals_by_method: Json;
          payment_reference: string | null;
          note: string | null;
          created_at: string;
          settled_at: string | null;
          settled_by: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      provider_settlement_accounts: {
        Row: {
          provider_id: string;
          debt_warned_at: string | null;
          debt_warned_net: number | null;
          debt_blocked_notified_at: string | null;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      provider_onboarding_events: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_role: string;
          created_at: string;
          id: string;
          metadata: Json;
          new_status: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          previous_status: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          provider_id: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_role: string;
          created_at?: string;
          id?: string;
          metadata?: Json;
          new_status?: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          previous_status?: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          provider_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_role?: string;
          created_at?: string;
          id?: string;
          metadata?: Json;
          new_status?: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          previous_status?: Database["public"]["Enums"]["provider_onboarding_status"] | null;
          provider_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_onboarding_events_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_references: {
        Row: {
          created_at: string;
          full_name: string;
          id: string;
          notes: string | null;
          phone: string;
          provider_id: string;
          relationship: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          full_name: string;
          id?: string;
          notes?: string | null;
          phone: string;
          provider_id: string;
          relationship: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          full_name?: string;
          id?: string;
          notes?: string | null;
          phone?: string;
          provider_id?: string;
          relationship?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_references_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_requirement_fulfillments: {
        Row: {
          created_at: string;
          evidence_storage_path: string | null;
          id: string;
          notes: string | null;
          provider_id: string;
          requirement_id: string;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          evidence_storage_path?: string | null;
          id?: string;
          notes?: string | null;
          provider_id: string;
          requirement_id: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          evidence_storage_path?: string | null;
          id?: string;
          notes?: string | null;
          provider_id?: string;
          requirement_id?: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_requirement_fulfillments_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_requirement_fulfillments_requirement_id_fkey";
            columns: ["requirement_id"];
            isOneToOne: false;
            referencedRelation: "service_requirements";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_services: {
        Row: {
          created_at: string;
          flagged_for_review: boolean;
          id: string;
          online_price_change_reason: string | null;
          online_price_change_requested_at: string | null;
          online_price_override: number | null;
          pending_online_price_override: number | null;
          pending_price_override: number | null;
          preparation_notes: string | null;
          price_change_reason: string | null;
          price_change_requested_at: string | null;
          price_override: number | null;
          provider_id: string;
          rejection_reason: string | null;
          reviewed_at: string | null;
          service_id: string;
          status: string;
        };
        Insert: {
          created_at?: string;
          flagged_for_review?: boolean;
          id?: string;
          online_price_change_reason?: string | null;
          online_price_change_requested_at?: string | null;
          online_price_override?: number | null;
          pending_online_price_override?: number | null;
          pending_price_override?: number | null;
          preparation_notes?: string | null;
          price_change_reason?: string | null;
          price_change_requested_at?: string | null;
          price_override?: number | null;
          provider_id: string;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          service_id: string;
          status?: string;
        };
        Update: {
          created_at?: string;
          flagged_for_review?: boolean;
          id?: string;
          online_price_change_reason?: string | null;
          online_price_change_requested_at?: string | null;
          online_price_override?: number | null;
          pending_online_price_override?: number | null;
          pending_price_override?: number | null;
          preparation_notes?: string | null;
          price_change_reason?: string | null;
          price_change_requested_at?: string | null;
          price_override?: number | null;
          provider_id?: string;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          service_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_services_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_services_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_teaching_capabilities: {
        Row: {
          created_at: string;
          curriculum_id: string;
          id: string;
          level_id: string;
          provider_id: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          service_id: string;
          session_duration_min: number;
          session_price: number;
          status: string;
          subject_id: string;
          submitted_at: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          curriculum_id: string;
          id?: string;
          level_id: string;
          provider_id: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_id: string;
          session_duration_min: number;
          session_price: number;
          status?: string;
          subject_id: string;
          submitted_at?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          curriculum_id?: string;
          id?: string;
          level_id?: string;
          provider_id?: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_id?: string;
          session_duration_min?: number;
          session_price?: number;
          status?: string;
          subject_id?: string;
          submitted_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_teaching_capabilities_curriculum_id_fkey";
            columns: ["curriculum_id"];
            isOneToOne: false;
            referencedRelation: "teaching_curricula";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_teaching_capabilities_level_id_fkey";
            columns: ["level_id"];
            isOneToOne: false;
            referencedRelation: "teaching_levels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_teaching_capabilities_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_teaching_capabilities_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "provider_teaching_capabilities_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "teaching_subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_vacations: {
        Row: {
          created_at: string;
          end_date: string;
          id: string;
          provider_id: string;
          reason: string | null;
          start_date: string;
        };
        Insert: {
          created_at?: string;
          end_date: string;
          id?: string;
          provider_id: string;
          reason?: string | null;
          start_date: string;
        };
        Update: {
          created_at?: string;
          end_date?: string;
          id?: string;
          provider_id?: string;
          reason?: string | null;
          start_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_vacations_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      providers: {
        Row: {
          babysitting_extra_child_price: number;
          special_needs_experience: boolean;
          bio_ar: string | null;
          bio_en: string | null;
          buffer_minutes: number;
          city: string | null;
          governorate: string | null;
          offering_mode: string;
          country: string;
          created_at: string;
          deleted_at: string | null;
          hourly_rate: number;
          id: string;
          is_active: boolean;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          last_review_at: string | null;
          max_advance_days: number;
          max_children_per_booking: number | null;
          min_notice_hours: number;
          onboarding_status: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          response_time_min: number | null;
          resubmitted_at: string | null;
          review_reason_code: string | null;
          review_reason_public: string | null;
          submitted_at: string | null;
          updated_at: string;
          vacation_mode: boolean;
          years_experience: number;
        };
        Insert: {
          babysitting_extra_child_price?: number;
          special_needs_experience?: boolean;
          bio_ar?: string | null;
          bio_en?: string | null;
          buffer_minutes?: number;
          city?: string | null;
          governorate?: string | null;
          offering_mode?: string;
          country?: string;
          created_at?: string;
          deleted_at?: string | null;
          hourly_rate?: number;
          id?: string;
          is_active?: boolean;
          is_top_pro?: boolean;
          is_verified?: boolean;
          languages?: string[];
          last_review_at?: string | null;
          max_advance_days?: number;
          max_children_per_booking?: number | null;
          min_notice_hours?: number;
          onboarding_status?: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          response_time_min?: number | null;
          resubmitted_at?: string | null;
          review_reason_code?: string | null;
          review_reason_public?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          vacation_mode?: boolean;
          years_experience?: number;
        };
        Update: {
          babysitting_extra_child_price?: number;
          special_needs_experience?: boolean;
          bio_ar?: string | null;
          bio_en?: string | null;
          buffer_minutes?: number;
          city?: string | null;
          governorate?: string | null;
          offering_mode?: string;
          country?: string;
          created_at?: string;
          deleted_at?: string | null;
          hourly_rate?: number;
          id?: string;
          is_active?: boolean;
          is_top_pro?: boolean;
          is_verified?: boolean;
          languages?: string[];
          last_review_at?: string | null;
          max_advance_days?: number;
          max_children_per_booking?: number | null;
          min_notice_hours?: number;
          onboarding_status?: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id?: string;
          response_time_min?: number | null;
          resubmitted_at?: string | null;
          review_reason_code?: string | null;
          review_reason_public?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          vacation_mode?: boolean;
          years_experience?: number;
        };
        Relationships: [
          {
            foreignKeyName: "providers_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth_key: string;
          created_at: string;
          device_label: string | null;
          endpoint: string;
          id: string;
          last_seen_at: string;
          p256dh: string;
          revoked_at: string | null;
          user_id: string;
        };
        Insert: {
          auth_key: string;
          created_at?: string;
          device_label?: string | null;
          endpoint: string;
          id?: string;
          last_seen_at?: string;
          p256dh: string;
          revoked_at?: string | null;
          user_id: string;
        };
        Update: {
          auth_key?: string;
          created_at?: string;
          device_label?: string | null;
          endpoint?: string;
          id?: string;
          last_seen_at?: string;
          p256dh?: string;
          revoked_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      ratings_summary: {
        Row: {
          provider_id: string;
          rating_avg: number;
          rating_count: number;
          updated_at: string;
        };
        Insert: {
          provider_id: string;
          rating_avg?: number;
          rating_count?: number;
          updated_at?: string;
        };
        Update: {
          provider_id?: string;
          rating_avg?: number;
          rating_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ratings_summary_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: true;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      reviews: {
        Row: {
          booking_id: string;
          comment: string | null;
          created_at: string;
          customer_id: string;
          deleted_at: string | null;
          id: string;
          provider_id: string;
          provider_reply: string | null;
          rating: number;
          updated_at: string;
        };
        Insert: {
          booking_id: string;
          comment?: string | null;
          created_at?: string;
          customer_id: string;
          deleted_at?: string | null;
          id?: string;
          provider_id: string;
          provider_reply?: string | null;
          rating: number;
          updated_at?: string;
        };
        Update: {
          booking_id?: string;
          comment?: string | null;
          created_at?: string;
          customer_id?: string;
          deleted_at?: string | null;
          id?: string;
          provider_id?: string;
          provider_reply?: string | null;
          rating?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reviews_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      service_requirements: {
        Row: {
          code: string;
          created_at: string;
          description_ar: string | null;
          description_en: string | null;
          evidence_required: boolean;
          fulfillment_mode: string;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_en: string;
          provider_extra_fee: number;
          required_during_booking: boolean;
          required_for_provider_approval: boolean;
          requirement_type: string;
          service_id: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          evidence_required?: boolean;
          fulfillment_mode?: string;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_en: string;
          provider_extra_fee?: number;
          required_during_booking?: boolean;
          required_for_provider_approval?: boolean;
          requirement_type: string;
          service_id: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          description_ar?: string | null;
          description_en?: string | null;
          evidence_required?: boolean;
          fulfillment_mode?: string;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          provider_extra_fee?: number;
          required_during_booking?: boolean;
          required_for_provider_approval?: boolean;
          requirement_type?: string;
          service_id?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_requirements_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
        ];
      };
      services: {
        Row: {
          base_price: number;
          category_id: string;
          created_at: string;
          deleted_at: string | null;
          description_ar: string | null;
          description_en: string | null;
          fixed_start_time: string | null;
          duration_min: number;
          id: string;
          is_active: boolean;
          allowed_session_durations: number[] | null;
          maximum_extras_total: number | null;
          maximum_price: number | null;
          minimum_price: number | null;
          name_ar: string;
          name_en: string;
          online_allowed: boolean;
          pricing_model: string;
          provider_pricing_allowed: boolean;
          requires_teaching_curriculum: boolean;
          slug: string;
          updated_at: string;
        };
        Insert: {
          base_price?: number;
          category_id: string;
          created_at?: string;
          deleted_at?: string | null;
          description_ar?: string | null;
          description_en?: string | null;
          fixed_start_time?: string | null;
          duration_min?: number;
          id?: string;
          is_active?: boolean;
          allowed_session_durations?: number[] | null;
          maximum_extras_total?: number | null;
          maximum_price?: number | null;
          minimum_price?: number | null;
          name_ar: string;
          name_en: string;
          online_allowed?: boolean;
          pricing_model?: string;
          provider_pricing_allowed?: boolean;
          requires_teaching_curriculum?: boolean;
          slug: string;
          updated_at?: string;
        };
        Update: {
          base_price?: number;
          category_id?: string;
          created_at?: string;
          deleted_at?: string | null;
          description_ar?: string | null;
          description_en?: string | null;
          fixed_start_time?: string | null;
          duration_min?: number;
          id?: string;
          is_active?: boolean;
          allowed_session_durations?: number[] | null;
          maximum_extras_total?: number | null;
          maximum_price?: number | null;
          minimum_price?: number | null;
          name_ar?: string;
          name_en?: string;
          online_allowed?: boolean;
          pricing_model?: string;
          provider_pricing_allowed?: boolean;
          requires_teaching_curriculum?: boolean;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "services_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      settings: {
        Row: {
          key: string;
          updated_at: string;
          value: Json;
        };
        Insert: {
          key: string;
          updated_at?: string;
          value: Json;
        };
        Update: {
          key?: string;
          updated_at?: string;
          value?: Json;
        };
        Relationships: [];
      };
      support_tickets: {
        Row: {
          assigned_admin_id: string | null;
          booking_id: string;
          category: string;
          created_at: string;
          description: string;
          id: string;
          opened_by_role: string;
          resolution_notes: string | null;
          resolved_at: string | null;
          status: Database["public"]["Enums"]["ticket_status"];
          subject: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          assigned_admin_id?: string | null;
          booking_id: string;
          category: string;
          created_at?: string;
          description: string;
          id?: string;
          opened_by_role: string;
          resolution_notes?: string | null;
          resolved_at?: string | null;
          status?: Database["public"]["Enums"]["ticket_status"];
          subject: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          assigned_admin_id?: string | null;
          booking_id?: string;
          category?: string;
          created_at?: string;
          description?: string;
          id?: string;
          opened_by_role?: string;
          resolution_notes?: string | null;
          resolved_at?: string | null;
          status?: Database["public"]["Enums"]["ticket_status"];
          subject?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "support_tickets_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      teaching_curricula: {
        Row: {
          code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      service_teaching_levels: {
        Row: {
          level_id: string;
          service_id: string;
        };
        Insert: {
          level_id: string;
          service_id: string;
        };
        Update: {
          level_id?: string;
          service_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_teaching_levels_level_id_fkey";
            columns: ["level_id"];
            isOneToOne: false;
            referencedRelation: "teaching_levels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_teaching_levels_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
        ];
      };
      teaching_levels: {
        Row: {
          code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          level_kind: string;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          level_kind?: string;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      teaching_subject_services: {
        Row: {
          service_id: string;
          subject_id: string;
        };
        Insert: {
          service_id: string;
          subject_id: string;
        };
        Update: {
          service_id?: string;
          subject_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teaching_subject_services_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teaching_subject_services_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "teaching_subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      teaching_subjects: {
        Row: {
          code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          max_session_duration_min: number;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          code: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          max_session_duration_min?: number;
          name_ar: string;
          name_en: string;
          sort_order: number;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          max_session_duration_min?: number;
          name_ar?: string;
          name_en?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      ticket_messages: {
        Row: {
          author_id: string;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          ticket_id: string;
        };
        Insert: {
          author_id: string;
          author_role: string;
          body: string;
          created_at?: string;
          id?: string;
          ticket_id: string;
        };
        Update: {
          author_id?: string;
          author_role?: string;
          body?: string;
          created_at?: string;
          id?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey";
            columns: ["ticket_id"];
            isOneToOne: false;
            referencedRelation: "support_tickets";
            referencedColumns: ["id"];
          },
        ];
      };
      transactions: {
        Row: {
          amount: number;
          created_at: string;
          currency: string;
          id: string;
          kind: string;
          metadata: Json;
          payment_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          currency?: string;
          id?: string;
          kind: string;
          metadata?: Json;
          payment_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          currency?: string;
          id?: string;
          kind?: string;
          metadata?: Json;
          payment_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transactions_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
        ];
      };
      trust_scores: {
        Row: {
          cancelled_bookings: number;
          completed_bookings: number;
          completion_score: number;
          components: Json;
          incident_count: number;
          incidents_score: number;
          no_show_count: number;
          provider_id: string;
          reliability_score: number;
          repeat_score: number;
          response_score: number;
          review_score: number;
          score: number;
          tenure_score: number;
          total_bookings: number;
          updated_at: string;
          verification_score: number;
        };
        Insert: {
          cancelled_bookings?: number;
          completed_bookings?: number;
          completion_score?: number;
          components?: Json;
          incident_count?: number;
          incidents_score?: number;
          no_show_count?: number;
          provider_id: string;
          reliability_score?: number;
          repeat_score?: number;
          response_score?: number;
          review_score?: number;
          score?: number;
          tenure_score?: number;
          total_bookings?: number;
          updated_at?: string;
          verification_score?: number;
        };
        Update: {
          cancelled_bookings?: number;
          completed_bookings?: number;
          completion_score?: number;
          components?: Json;
          incident_count?: number;
          incidents_score?: number;
          no_show_count?: number;
          provider_id?: string;
          reliability_score?: number;
          repeat_score?: number;
          response_score?: number;
          review_score?: number;
          score?: number;
          tenure_score?: number;
          total_bookings?: number;
          updated_at?: string;
          verification_score?: number;
        };
        Relationships: [
          {
            foreignKeyName: "trust_scores_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: true;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      verification_records: {
        Row: {
          created_at: string;
          expires_at: string | null;
          id: string;
          kind: string;
          notes: string | null;
          provider_id: string;
          rejected_reason: string | null;
          renewal_required_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["verification_status"];
          submitted_at: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        Insert: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          kind: string;
          notes?: string | null;
          provider_id: string;
          rejected_reason?: string | null;
          renewal_required_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["verification_status"];
          submitted_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          kind?: string;
          notes?: string | null;
          provider_id?: string;
          rejected_reason?: string | null;
          renewal_required_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["verification_status"];
          submitted_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "verification_records_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
        ];
      };
      zone_combinations: {
        Row: {
          created_at: string;
          created_by: string | null;
          zone_a: string;
          zone_b: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          zone_a: string;
          zone_b: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          zone_a?: string;
          zone_b?: string;
        };
        Relationships: [
          {
            foreignKeyName: "zone_combinations_zone_a_fkey";
            columns: ["zone_a"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "zone_combinations_zone_b_fkey";
            columns: ["zone_b"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
        ];
      };
      zone_providers: {
        Row: {
          created_at: string;
          id: string;
          provider_id: string;
          zone_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          provider_id: string;
          zone_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          provider_id?: string;
          zone_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "zone_providers_provider_id_fkey";
            columns: ["provider_id"];
            isOneToOne: false;
            referencedRelation: "providers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "zone_providers_zone_id_fkey";
            columns: ["zone_id"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
        ];
      };
      zone_services: {
        Row: {
          created_at: string;
          id: string;
          service_id: string;
          zone_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          service_id: string;
          zone_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          service_id?: string;
          zone_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "zone_services_service_id_fkey";
            columns: ["service_id"];
            isOneToOne: false;
            referencedRelation: "services";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "zone_services_zone_id_fkey";
            columns: ["zone_id"];
            isOneToOne: false;
            referencedRelation: "zones";
            referencedColumns: ["id"];
          },
        ];
      };
      zones: {
        Row: {
          boundary_type: string;
          center_lat: number | null;
          center_lng: number | null;
          created_at: string;
          id: string;
          is_active: boolean;
          name_ar: string;
          name_en: string;
          polygon: Json | null;
          radius_km: number | null;
          travel_fee: number;
          updated_at: string;
        };
        Insert: {
          boundary_type?: string;
          center_lat?: number | null;
          center_lng?: number | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name_ar: string;
          name_en: string;
          polygon?: Json | null;
          radius_km?: number | null;
          travel_fee?: number;
          updated_at?: string;
        };
        Update: {
          boundary_type?: string;
          center_lat?: number | null;
          center_lng?: number | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name_ar?: string;
          name_en?: string;
          polygon?: Json | null;
          radius_km?: number | null;
          travel_fee?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      admin_identity_conflicts: {
        Row: {
          details: string | null;
          email: string | null;
          full_name: string | null;
          issue_code: string | null;
          phone: string | null;
          provider_id: string | null;
          user_id: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      _segments_intersect: {
        Args: {
          ax: number;
          ay: number;
          bx: number;
          byy: number;
          cx: number;
          cy: number;
          dx: number;
          dy: number;
        };
        Returns: boolean;
      };
      admin_activate_campaign: {
        Args: { p_campaign_id: string };
        Returns: undefined;
      };
      admin_cancel_campaign: {
        Args: { p_campaign_id: string };
        Returns: undefined;
      };
      admin_customer_identity_ids: {
        Args: never;
        Returns: {
          user_id: string;
        }[];
      };
      admin_monitoring_summary: {
        Args: { p_since?: string };
        Returns: {
          failed_notifications: number;
          failed_payments: number;
          oldest_error_at: string | null;
          oldest_failed_notification_at: string | null;
          oldest_failed_payment_at: string | null;
          recent_errors: number;
        }[];
      };
      error_log_client_rate_limit_allow: {
        Args: {
          p_limit?: number;
          p_rate_key: string;
          p_window_seconds?: number;
        };
        Returns: boolean;
      };
      admin_operations_summary: {
        Args: never;
        Returns: {
          item_count: number;
          oldest_at: string;
          queue: string;
        }[];
      };
      admin_preview_campaign_audience: {
        Args: { p_target: string };
        Returns: number;
      };
      admin_provider_identity_ids: {
        Args: never;
        Returns: {
          provider_id: string;
        }[];
      };
      admin_provider_onboarding_action: {
        Args: {
          p_action: string;
          p_notes_internal?: string;
          p_provider_id: string;
          p_reason_code?: string;
          p_reason_public?: string;
        };
        Returns: undefined;
      };
      admin_provider_onboarding_review: {
        Args: { p_provider_id: string };
        Returns: Json;
      };
      admin_resolve_dispute: {
        Args: {
          p_admin_notes?: string;
          p_booking_status?: string;
          p_dispute_id: string;
          p_status: string;
        };
        Returns: string;
      };
      admin_resolve_no_show: {
        Args: {
          p_admin_notes?: string;
          p_booking_status?: string;
          p_report_id: string;
          p_status: string;
        };
        Returns: string;
      };
      admin_hide_ugc_review: {
        Args: { p_admin_notes?: string; p_review_id: string };
        Returns: string;
      };
      admin_resolve_ugc_report: {
        Args: { p_admin_notes?: string; p_report_id: string; p_status: string };
        Returns: string;
      };
      block_chat_conversation: {
        Args: { p_conversation_id: string };
        Returns: string;
      };
      unblock_chat_conversation: {
        Args: { p_conversation_id: string };
        Returns: string;
      };
      admin_close_provider_incident: {
        Args: { p_admin_notes?: string; p_incident_id: string; p_status: string };
        Returns: string;
      };
      admin_unblock_chat_block: {
        Args: { p_admin_notes?: string; p_block_id: string };
        Returns: string;
      };
      list_my_chat_blocks: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          conversation_id: string | null;
          other_user_id: string;
          other_full_name: string;
          created_at: string;
        }[];
      };
      admin_list_chat_blocks: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          conversation_id: string | null;
          customer_id: string;
          provider_user_id: string;
          blocked_by: string;
          blocked_by_name: string;
          created_at: string;
        }[];
      };
      list_my_ugc_reports: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          subject_type: string;
          reason: string;
          status: string;
          message_id: string | null;
          conversation_id: string | null;
          review_id: string | null;
          created_at: string;
        }[];
      };
      my_chat_block_status: {
        Args: { p_conversation_id: string };
        Returns: boolean;
      };
      report_ugc: {
        Args: {
          p_conversation_id?: string | null;
          p_detail?: string | null;
          p_message_id?: string | null;
          p_reason: string;
          p_review_id?: string | null;
          p_subject_type: string;
        };
        Returns: string;
      };
      admin_resolve_reschedule: {
        Args: { p_action: string; p_reason: string; p_request_id: string };
        Returns: undefined;
      };
      admin_set_booking_status: {
        Args: {
          p_booking_id: string;
          p_status: Database["public"]["Enums"]["booking_status"];
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_set_booking_session_times: {
        Args: {
          p_booking_id: string;
          p_session_started_at?: string | null;
          p_session_ended_at?: string | null;
          p_arrival_confirmed_at?: string | null;
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_bookings_needing_lifecycle_attention: {
        Args: Record<string, never>;
        Returns: string[];
      };
      admin_retry_notification: { Args: { p_id: string }; Returns: undefined };
      admin_list_provider_teaching_capabilities: {
        Args: { p_provider_id: string };
        Returns: {
          curriculum_code: string;
          curriculum_id: string;
          curriculum_name_ar: string;
          curriculum_name_en: string;
          id: string;
          level_code: string;
          level_id: string;
          level_name_ar: string;
          level_name_en: string;
          provider_id: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          service_id: string;
          session_duration_min: number;
          session_price: number;
          status: string;
          subject_code: string;
          subject_id: string;
          subject_name_ar: string;
          subject_name_en: string;
          submitted_at: string;
        }[];
      };
      admin_review_provider_document: {
        Args: {
          p_document_id: string;
          p_expires_at?: string;
          p_reason?: string;
          p_status: Database["public"]["Enums"]["verification_status"];
        };
        Returns: undefined;
      };
      admin_review_teaching_group: {
        Args: { p_ids: string[]; p_review_note?: string; p_status: string };
        Returns: undefined;
      };
      admin_review_teaching_capability: {
        Args: { p_id: string; p_review_note?: string; p_status: string };
        Returns: undefined;
      };
      admin_set_default_payment_method: {
        Args: { p_id: string };
        Returns: undefined;
      };
      admin_set_provider_service_status: {
        Args: { p_id: string; p_reason?: string; p_status: string };
        Returns: undefined;
      };
      admin_set_provider_verification: {
        Args: { p_provider_id: string; p_reason?: string; p_verified: boolean };
        Returns: undefined;
      };
      admin_sync_zone_combinations: {
        Args: { p_partner_zone_ids: string[]; p_zone_id: string };
        Returns: undefined;
      };
      admin_swap_cancellation_reason_order: {
        Args: { p_first_id: string; p_second_id: string };
        Returns: {
          display_order: number;
          id: string;
        }[];
      };
      admin_swap_payment_method_order: {
        Args: { p_first_id: string; p_second_id: string };
        Returns: {
          display_order: number;
          id: string;
        }[];
      };
      admin_swap_service_requirement_order: {
        Args: { p_first_id: string; p_second_id: string };
        Returns: {
          id: string;
          sort_order: number;
        }[];
      };
      apply_provider_onboarding_status: {
        Args: {
          p_action: string;
          p_actor_id: string;
          p_actor_role: string;
          p_metadata?: Json;
          p_new_status: Database["public"]["Enums"]["provider_onboarding_status"];
          p_notes_internal?: string;
          p_provider_id: string;
          p_reason_code?: string;
          p_reason_public?: string;
        };
        Returns: undefined;
      };
      assert_onboarding_internal_call: { Args: never; Returns: undefined };
      audit_redact_jsonb: {
        Args: { p_deny_keys: string[]; p_value: Json };
        Returns: Json;
      };
      booking_request_fingerprint: {
        Args: {
          p_address_id: string;
          p_end_at: string;
          p_family_member_id: string;
          p_notes: string;
          p_promo_code_id: string;
          p_provider_id: string;
          p_requirement_selections: Json;
          p_service_id: string;
          p_start_at: string;
          p_teaching_capability_id?: string;
          p_teaching_curriculum_code?: string;
          p_teaching_level_code?: string;
          p_teaching_subject_code?: string;
        };
        Returns: string;
      };
      cancel_booking: {
        Args: { p_booking_id: string; p_note?: string; p_reason_id: string };
        Returns: string;
      };
      cancel_reschedule_request: {
        Args: { p_request_id: string };
        Returns: undefined;
      };
      check_booking_slot: {
        Args: {
          p_end: string;
          p_exclude_booking_id?: string;
          p_provider_id: string;
          p_start: string;
        };
        Returns: undefined;
      };
      check_zone_overlap: {
        Args: { p_exclude_zone_id?: string; p_polygon: Json };
        Returns: {
          name_ar: string;
          name_en: string;
          zone_id: string;
        }[];
      };
      claim_notification_outbox_batch: {
        Args: { p_batch_size?: number; p_stale_minutes?: number };
        Returns: {
          attempts: number;
          created_at: string;
          id: string;
          idempotency_key: string;
          last_error_safe: string | null;
          next_attempt_at: string;
          notification_id: string;
          processed_at: string | null;
          processing_started_at: string | null;
          recipient_user_id: string;
          status: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "notification_outbox";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_password_setup_authorization: {
        Args: {
          p_auth_id: string;
          p_phone: string;
          p_purpose: Database["public"]["Enums"]["otp_purpose"];
          p_user_id: string;
        };
        Returns: string;
      };
      create_booking: {
        Args: {
          p_address_id?: string | null;
          p_end_at: string;
          p_family_member_id?: string;
          p_idempotency_key: string;
          p_notes?: string;
          p_promo_code_id?: string;
          p_provider_id: string;
          p_requirement_selections?: Json;
          p_service_id: string;
          p_start_at: string;
          p_teaching_capability_id?: string;
          p_teaching_curriculum_code?: string;
          p_teaching_level_code?: string;
          p_teaching_subject_code?: string;
          p_supervision_mode?: string;
          p_service_mode?: string;
          p_children?: string[];
          p_babysitting_details?: Json;
          p_elder_care_details?: Json;
        };
        Returns: Json;
      };
      provider_set_elder_care_terms: {
        Args: {
          p_care_type: "nurse" | "companion";
          p_skills?: string[];
        };
        Returns: Json;
      };
      provider_elder_care_licensed_badge: {
        Args: { p_provider_id: string };
        Returns: boolean;
      };
      get_elder_visit_report: {
        Args: { p_booking_id: string };
        Returns: Json;
      };
      submit_elder_visit_report: {
        Args: {
          p_booking_id: string;
          p_blood_pressure_systolic?: number;
          p_blood_pressure_diastolic?: number;
          p_blood_sugar?: number;
          p_temperature_c?: number;
          p_pulse?: number;
          p_medications_given?: Json;
          p_medications_other?: string;
          p_general_condition?: string;
          p_notes?: string;
        };
        Returns: string;
      };
      babysitting_provider_terms: {
        Args: { p_provider_ids: string[] };
        Returns: {
          age_groups: string[];
          extra_child_price: number;
          max_children: number | null;
          provider_id: string;
          special_needs_experience: boolean;
        }[];
      };
      elder_care_provider_terms: {
        Args: { p_provider_ids: string[] };
        Returns: {
          care_type: "nurse" | "companion" | null;
          elder_care_skills: string[];
          licensed: boolean;
          provider_id: string;
        }[];
      };
      create_provider_profile: {
        Args: {
          p_bio_ar: string;
          p_bio_en: string;
          p_city: string;
          p_hourly_rate: number;
          p_languages: string[];
          p_years_experience: number;
        };
        Returns: {
          bio_ar: string | null;
          bio_en: string | null;
          buffer_minutes: number;
          city: string | null;
          country: string;
          created_at: string;
          deleted_at: string | null;
          hourly_rate: number;
          id: string;
          is_active: boolean;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          last_review_at: string | null;
          max_advance_days: number;
          max_children_per_booking: number | null;
          min_notice_hours: number;
          onboarding_status: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          response_time_min: number | null;
          resubmitted_at: string | null;
          review_reason_code: string | null;
          review_reason_public: string | null;
          submitted_at: string | null;
          updated_at: string;
          vacation_mode: boolean;
          years_experience: number;
        };
        SetofOptions: {
          from: "*";
          to: "providers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_support_ticket: {
        Args: {
          p_booking_id: string;
          p_category: string;
          p_description: string;
          p_subject: string;
        };
        Returns: string;
      };
      expand_campaign_recipients: {
        Args: { p_campaign_id: string };
        Returns: number;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      is_not_suspended: { Args: { _user_id: string }; Returns: boolean };
      is_phase1_category_slug: { Args: { p_slug: string }; Returns: boolean };
      log_provider_onboarding_event: {
        Args: {
          p_action: string;
          p_actor_id: string;
          p_actor_role: string;
          p_metadata?: Json;
          p_new_status: Database["public"]["Enums"]["provider_onboarding_status"];
          p_previous_status: Database["public"]["Enums"]["provider_onboarding_status"];
          p_provider_id: string;
        };
        Returns: undefined;
      };
      mark_push_subscription_expired: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      marketplace_eligibility_internal: {
        Args: {
          p_address_id?: string;
          p_provider_id: string;
          p_service_id?: string;
        };
        Returns: {
          account_active: boolean;
          address_covered: boolean;
          availability_valid: boolean;
          effective_price: number;
          evidence_approved: boolean;
          failure_reasons: string[];
          identity_valid: boolean;
          is_eligible: boolean;
          maximum_price: number;
          minimum_price: number;
          operational_clear: boolean;
          price_valid: boolean;
          provider_id: string;
          requirements_complete: boolean;
          service_active: boolean;
          service_approved: boolean;
          service_id: string;
          service_name_ar: string;
          service_name_en: string;
          verified: boolean;
          zone_covered: boolean;
        }[];
      };
      booking_party_profiles: {
        Args: { p_booking_ids: string[] };
        Returns: {
          area: string | null;
          booking_id: string;
          member_age_years: number | null;
          member_first_name: string | null;
          other_avatar_url: string | null;
          other_name: string | null;
          other_phone: string | null;
          other_user_id: string;
          viewer_role: string;
          zone_name_ar: string | null;
          zone_name_en: string | null;
        }[];
      };
      booking_party_profiles_with_member_age: {
        Args: { p_booking_ids: string[] };
        Returns: {
          area: string | null;
          booking_id: string;
          member_age_years: number | null;
          member_age_months: number | null;
          member_first_name: string | null;
          other_avatar_style: string | null;
          other_avatar_url: string | null;
          other_name: string | null;
          other_phone: string | null;
          other_user_id: string;
          viewer_role: string;
          zone_name_ar: string | null;
          zone_name_en: string | null;
        }[];
      };
      set_my_contact_phone: {
        Args: { p_phone: string };
        Returns: string;
      };
      my_phone_verification: {
        Args: never;
        Returns: Json;
      };
      famy_mark_phone_verified: {
        Args: { p_phone: string; p_user_id: string };
        Returns: string;
      };
      marketplace_provider_bookable_services: {
        Args: { p_address_id?: string; p_provider_id: string };
        Returns: {
          effective_price: number | null;
          service_id: string;
        }[];
      };
      marketplace_provider_booking_settings: {
        Args: {
          p_address_id?: string;
          p_provider_id: string;
          p_service_id?: string;
        };
        Returns: {
          buffer_minutes: number;
          max_advance_days: number;
          min_notice_hours: number;
          vacation_mode: boolean;
        }[];
      };
      marketplace_provider_details: {
        Args: { p_address_id?: string; p_provider_id: string };
        Returns: {
          avatar_style: string | null;
          avatar_url: string;
          bio_ar: string;
          bio_en: string;
          category_slug: string;
          city: string;
          full_name: string;
          hourly_rate: number;
          id: string;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          rating_avg: number;
          rating_count: number;
          response_time_min: number;
          service_id: string;
          service_name_ar: string;
          service_name_en: string;
          service_slug: string;
          trust_score: number;
          years_experience: number;
        }[];
      };
      normalize_reference_phone: { Args: { p_phone: string }; Returns: string };
      open_booking_dispute: {
        Args: {
          p_booking_id: string;
          p_description: string;
          p_evidence_paths?: string[];
          p_reason: string;
        };
        Returns: string;
      };
      otp_begin_send: {
        Args: {
          p_expires_at: string;
          p_ip_address: string;
          p_ip_limit?: number;
          p_ip_window?: string;
          p_otp_hash: string;
          p_phone: string;
          p_phone_limit?: number;
          p_phone_window?: string;
          p_purpose: Database["public"]["Enums"]["otp_purpose"];
          p_request_id: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      otp_verify_and_consume: {
        Args: {
          p_code: string;
          p_max_attempts?: number;
          p_phone: string;
          p_purpose: Database["public"]["Enums"]["otp_purpose"];
        };
        Returns: string;
      };
      point_in_polygon: {
        Args: { p_lat: number; p_lng: number; p_polygon: Json };
        Returns: boolean;
      };
      polygon_self_intersects: { Args: { p_polygon: Json }; Returns: boolean };
      process_due_campaigns: { Args: never; Returns: number };
      process_due_reminders: { Args: never; Returns: number };
      expire_pending_bookings: { Args: never; Returns: number };
      admin_reconcile_booking_ledger: {
        Args: { p_booking_id: string; p_reason: string };
        Returns: undefined;
      };
      provider_settlement_period_containing: {
        Args: { p_moment: string };
        Returns: {
          period_start: string;
          period_end: string;
        }[];
      };
      admin_finance_summary: {
        Args: { p_from: string; p_to: string };
        Returns: Json;
      };
      admin_global_search: {
        Args: { p_query: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      admin_payment_queue: {
        Args: { p_tab: string; p_query?: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      admin_payment_queue_counts: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      admin_payment_situation: {
        Args: {
          p_status: string;
          p_payment_method_type: string;
          p_method: string;
          p_proof_path: string;
          p_booking_status: string;
          p_has_cash_ledger: boolean;
        };
        Returns: string;
      };
      admin_provider_statement: {
        Args: { p_provider_id: string; p_from: string; p_to: string };
        Returns: Json;
      };
      admin_reports: {
        Args: { p_from: string; p_to: string; p_group: string };
        Returns: Json;
      };
      admin_online_lessons_report: {
        Args: {
          p_from: string;
          p_to: string;
          p_subject?: string | null;
          p_provider?: string | null;
        };
        Returns: Json;
      };
      provider_net_as_of: {
        Args: { p_provider_id: string; p_as_of: string };
        Returns: number;
      };
      admin_finance_provider_rows: {
        Args: Record<PropertyKey, never>;
        Returns: Json[];
      };
      provider_settlement_closed_period: {
        Args: Record<PropertyKey, never>;
        Returns: {
          period_start: string;
          period_end: string;
          next_settlement_at: string;
        }[];
      };
      provider_balance: {
        Args: { p_provider_id: string };
        Returns: {
          total_credits: number;
          total_debits: number;
          net: number;
          cash_held_for_platform: number;
        }[];
      };
      provider_cash_debt_blocked: {
        Args: { p_provider_id: string };
        Returns: boolean;
      };
      admin_list_provider_ledger_entries: {
        Args: { p_provider_id: string; p_limit?: number };
        Returns: Json;
      };
      admin_list_provider_settlements: {
        Args: { p_provider_id: string };
        Returns: Json;
      };
      admin_mark_provider_settlement_settled: {
        Args: {
          p_settlement_id: string;
          p_reference: string;
          p_note: string | null;
          p_reason: string;
        };
        Returns: undefined;
      };
      admin_provider_ledger_adjustment: {
        Args: {
          p_provider_id: string;
          p_direction: string;
          p_amount: number;
          p_reason: string;
          p_note?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      set_primary_payout_method: {
        Args: { p_method_id: string };
        Returns: undefined;
      };
      admin_record_payment_refund: {
        Args: { p_payment_id: string; p_reference: string };
        Returns: undefined;
      };
      booking_cancellation_fee: {
        Args: { p_booking_id: string };
        Returns: number;
      };
      online_lesson_modification_closed_for_party: {
        Args: { p_booking_id: string };
        Returns: boolean;
      };
      cancellation_policy: {
        Args: Record<PropertyKey, never>;
        Returns: { fee_mode: string; fee_value: number; free_cancel_hours: number }[];
      };
      customer_submit_debt_instapay: {
        Args: { p_proof_path: string };
        Returns: string;
      };
      admin_payment_refund_breakdown: {
        Args: { p_payment_id: string };
        Returns: Json;
      };
      my_unpaid_fees: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          booking_id: string;
          kind: string;
          amount: number;
          created_at: string;
        }[];
      };
      admin_review_debt_settlement: {
        Args: { p_settlement_id: string; p_approve: boolean; p_reason?: string | null };
        Returns: undefined;
      };
      admin_waive_customer_debt: {
        Args: { p_debt_id: string; p_reason: string };
        Returns: undefined;
      };
      admin_record_debt_overpayment_refund: {
        Args: { p_settlement_id: string; p_reference: string };
        Returns: undefined;
      };
      admin_record_provider_debt_payment: {
        Args: {
          p_provider_id: string;
          p_amount: number;
          p_reference: string;
          p_reason: string;
          p_note?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      admin_record_historic_cash_collected: {
        Args: { p_booking_id: string; p_reason: string; p_note?: string | null };
        Returns: string;
      };
      run_provider_weekly_settlements: { Args: never; Returns: number };
      booking_expiry_settings: {
        Args: never;
        Returns: {
          min_hours_before_start: number;
          pending_ttl_hours: number;
          auto_complete_hours: number;
          completion_auto_from: string;
        }[];
      };
      booking_scheduling_settings: {
        Args: { p_booking_id: string };
        Returns: {
          is_active: boolean;
          vacation_mode: boolean;
          min_notice_hours: number;
          max_advance_days: number;
          buffer_minutes: number;
        }[];
      };
      auto_complete_bookings: { Args: never; Returns: number };
      provider_finalize_document_upload: {
        Args: {
          p_path: string;
          p_type: Database["public"]["Enums"]["document_type"];
        };
        Returns: string;
      };
      provider_marketplace_eligibility: {
        Args: {
          p_address_id?: string;
          p_provider_id: string;
          p_service_id?: string;
        };
        Returns: {
          account_active: boolean;
          address_covered: boolean;
          availability_valid: boolean;
          effective_price: number;
          evidence_approved: boolean;
          failure_reasons: string[];
          identity_valid: boolean;
          is_eligible: boolean;
          maximum_price: number;
          minimum_price: number;
          operational_clear: boolean;
          price_valid: boolean;
          provider_id: string;
          requirements_complete: boolean;
          service_active: boolean;
          service_approved: boolean;
          service_id: string;
          service_name_ar: string;
          service_name_en: string;
          verified: boolean;
          zone_covered: boolean;
          service_mode: string;
        }[];
      };
      provider_onboarding_submittable: {
        Args: { p_provider_id: string };
        Returns: Json;
      };
      provider_onboarding_completion: {
        Args: { p_provider_id: string };
        Returns: Json;
      };
      provider_onboarding_editable: {
        Args: {
          p_status: Database["public"]["Enums"]["provider_onboarding_status"];
        };
        Returns: boolean;
      };
      provider_onboarding_snapshot: { Args: never; Returns: Json };
      provider_prepare_document_upload: {
        Args: {
          p_content_type: string;
          p_size_bytes: number;
          p_type: Database["public"]["Enums"]["document_type"];
        };
        Returns: Json;
      };
      provider_remove_teaching_capability: { Args: { p_id: string }; Returns: undefined };
      provider_remove_onboarding_service: { Args: { p_service_id: string }; Returns: undefined };
      provider_cancel_service_request: { Args: { p_service_id: string }; Returns: undefined };
      provider_set_service_active: {
        Args: { p_service_id: string; p_active: boolean };
        Returns: Json;
      };
      provider_remove_service: { Args: { p_service_id: string }; Returns: Json };
      provider_cancel_price_change: { Args: { p_service_id: string }; Returns: undefined };
      provider_request_price_change: {
        Args: { p_service_id: string; p_price: number };
        Returns: undefined;
      };
      admin_review_price_change: {
        Args: {
          p_provider_service_id: string;
          p_decision: string;
          p_reason?: string | null;
        };
        Returns: undefined;
      };
      admin_review_online_price_change: {
        Args: {
          p_provider_service_id: string;
          p_decision: string;
          p_reason?: string | null;
        };
        Returns: undefined;
      };
      provider_request_online_price_change: {
        Args: { p_service_id: string; p_price: number };
        Returns: undefined;
      };
      provider_cancel_online_price_change: {
        Args: { p_service_id: string };
        Returns: undefined;
      };
      provider_request_service: {
        Args: { p_service_id: string; p_payload: Json; p_idempotency_key?: string | null };
        Returns: Json;
      };
      provider_resubmit_rejected_service: { Args: { p_service_id: string }; Returns: undefined };
      admin_get_provider_service_request: {
        Args: { p_provider_service_id: string };
        Returns: Json;
      };
      provider_required_documents_approved: {
        Args: { p_provider_id: string };
        Returns: boolean;
      };
      provider_set_babysitting_terms: {
        Args: { p_extra_child_price: number; p_special_needs_experience: boolean };
        Returns: Json;
      };
      provider_save_onboarding_section: {
        Args: { p_payload: Json; p_section: string };
        Returns: Json;
      };
      provider_start_onboarding: {
        Args: never;
        Returns: {
          bio_ar: string | null;
          bio_en: string | null;
          buffer_minutes: number;
          city: string | null;
          country: string;
          created_at: string;
          deleted_at: string | null;
          hourly_rate: number;
          id: string;
          is_active: boolean;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          last_review_at: string | null;
          max_advance_days: number;
          max_children_per_booking: number | null;
          min_notice_hours: number;
          onboarding_status: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          response_time_min: number | null;
          resubmitted_at: string | null;
          review_reason_code: string | null;
          review_reason_public: string | null;
          submitted_at: string | null;
          updated_at: string;
          vacation_mode: boolean;
          years_experience: number;
        };
        SetofOptions: {
          from: "*";
          to: "providers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      provider_submit_onboarding: { Args: never; Returns: Json };
      provider_update_service_zones: {
        Args: { p_primary_zone_id: string; p_secondary_zone_id?: string };
        Returns: undefined;
      };
      provider_save_teaching_group: {
        Args: {
          p_curriculum_id: string;
          p_learner_audience?: string;
          p_level_ids: string[];
          p_service_id: string;
          p_session_duration_min: number;
          p_session_price: number;
          p_subject_id: string;
        };
        Returns: Json;
      };
      provider_upsert_teaching_capability: {
        Args: {
          p_curriculum_id: string;
          p_id?: string;
          p_level_id: string;
          p_service_id: string;
          p_session_duration_min: number;
          p_session_price: number;
          p_subject_id: string;
        };
        Returns: string;
      };
      providers_safe_for_owner: {
        Args: { p_provider_id: string };
        Returns: {
          bio_ar: string;
          bio_en: string;
          city: string;
          id: string;
          is_active: boolean;
          is_verified: boolean;
          languages: string[];
          onboarding_status: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          review_reason_code: string;
          review_reason_public: string;
          submitted_at: string;
          years_experience: number;
        }[];
      };
      qa_reset_registry_provider_to_draft: {
        Args: { p_profile_id: string };
        Returns: {
          bio_ar: string | null;
          bio_en: string | null;
          buffer_minutes: number;
          city: string | null;
          country: string;
          created_at: string;
          deleted_at: string | null;
          hourly_rate: number;
          id: string;
          is_active: boolean;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          last_review_at: string | null;
          max_advance_days: number;
          max_children_per_booking: number | null;
          min_notice_hours: number;
          onboarding_status: Database["public"]["Enums"]["provider_onboarding_status"];
          profile_id: string;
          response_time_min: number | null;
          resubmitted_at: string | null;
          review_reason_code: string | null;
          review_reason_public: string | null;
          submitted_at: string | null;
          updated_at: string;
          vacation_mode: boolean;
          years_experience: number;
        };
        SetofOptions: {
          from: "*";
          to: "providers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      recompute_trust_score: {
        Args: { _provider_id: string };
        Returns: undefined;
      };
      register_push_subscription: {
        Args: {
          p_auth_key: string;
          p_device_label?: string;
          p_endpoint: string;
          p_p256dh: string;
        };
        Returns: string;
      };
      replace_provider_availability: {
        Args: { p_provider_id: string; p_rules: Json };
        Returns: undefined;
      };
      report_no_show: {
        Args: {
          p_booking_id: string;
          p_evidence_paths?: string[];
          p_reason: string;
        };
        Returns: string;
      };
      provider_busy_ranges: {
        Args: {
          p_exclude_booking_id?: string;
          p_from: string;
          p_provider_id: string;
          p_to: string;
        };
        Returns: {
          end_at: string;
          start_at: string;
        }[];
      };
      request_reschedule: {
        Args: {
          p_booking_id: string;
          p_proposed_end: string;
          p_proposed_start: string;
          p_reason: string;
        };
        Returns: string;
      };
      resolve_zone: {
        Args: { p_lat: number; p_lng: number };
        Returns: {
          name_ar: string;
          name_en: string;
          travel_fee: number;
          zone_id: string;
        }[];
      };
      respond_reschedule: {
        Args: {
          p_action: string;
          p_counter_end?: string;
          p_counter_start?: string;
          p_reason?: string;
          p_request_id: string;
        };
        Returns: string;
      };
      revoke_push_subscription: {
        Args: { p_endpoint: string };
        Returns: undefined;
      };
      revoke_push_subscription_by_id: {
        Args: { p_id: string };
        Returns: undefined;
      };
      search_marketplace_providers: {
        Args: { p_address_id?: string; p_service_id?: string; p_service_mode?: string };
        Returns: {
          avatar_style: string | null;
          avatar_url: string;
          bio_ar: string;
          bio_en: string;
          category_slug: string;
          city: string;
          full_name: string;
          hourly_rate: number;
          id: string;
          is_top_pro: boolean;
          is_verified: boolean;
          languages: string[];
          rating_avg: number;
          rating_count: number;
          response_time_min: number;
          service_id: string;
          service_name_ar: string;
          service_name_en: string;
          service_slug: string;
          trust_score: number;
          years_experience: number;
        }[];
      };
      get_active_featured_promo_codes: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          code: string;
          description_en: string | null;
          description_ar: string | null;
          discount_type: string;
          discount_value: number;
          minimum_booking_amount: number;
          expires_at: string | null;
          applicable_mode: string;
        }[];
      };
      account_deletion_check: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      anonymize_account: {
        Args: { p_user_id: string; p_confirm_wallet_forfeit?: boolean };
        Returns: Json;
      };
      validate_promo_code: {
        Args: {
          p_code: string;
          p_service_id: string;
          p_subtotal: number;
          p_service_mode?: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      app_role: "customer" | "provider" | "admin";
      booking_status:
        | "pending"
        | "confirmed"
        | "on_the_way"
        | "arrived"
        | "arrival_confirmed"
        | "in_progress"
        | "completion_requested"
        | "disputed"
        | "completed"
        | "cancelled"
        | "no_show";
      coupon_type: "percent" | "fixed";
      document_type:
        | "id_card"
        | "passport"
        | "criminal_record"
        | "certificate"
        | "other"
        | "id_card_front"
        | "id_card_back"
        | "profile_photo"
        | "nursing_syndicate_card"
        | "nursing_qualification";
      incident_severity: "low" | "medium" | "high" | "critical";
      incident_status: "open" | "investigating" | "resolved" | "dismissed";
      notification_channel: "in_app" | "email" | "sms" | "push" | "whatsapp";
      otp_purpose: "LOGIN" | "SIGNUP" | "RESET_PASSWORD";
      payment_method: "card" | "wallet" | "cash" | "instapay" | "paymob";
      payment_status:
        | "pending"
        | "authorized"
        | "captured"
        | "failed"
        | "refunded"
        | "partially_refunded"
        | "pending_review"
        | "rejected";
      provider_onboarding_status:
        | "DRAFT"
        | "SUBMITTED"
        | "UNDER_REVIEW"
        | "NEEDS_CHANGES"
        | "APPROVED"
        | "REJECTED"
        | "SUSPENDED";
      ticket_status: "open" | "pending" | "resolved" | "closed";
      verification_status: "pending" | "approved" | "rejected" | "expired" | "renewal_required";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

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
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["customer", "provider", "admin"],
      booking_status: [
        "pending",
        "confirmed",
        "on_the_way",
        "arrived",
        "arrival_confirmed",
        "in_progress",
        "completion_requested",
        "disputed",
        "completed",
        "cancelled",
        "no_show",
      ],
      coupon_type: ["percent", "fixed"],
      document_type: [
        "id_card",
        "passport",
        "criminal_record",
        "certificate",
        "other",
        "id_card_front",
        "id_card_back",
        "profile_photo",
        "nursing_syndicate_card",
        "nursing_qualification",
      ],
      incident_severity: ["low", "medium", "high", "critical"],
      incident_status: ["open", "investigating", "resolved", "dismissed"],
      notification_channel: ["in_app", "email", "sms", "push", "whatsapp"],
      otp_purpose: ["LOGIN", "SIGNUP", "RESET_PASSWORD"],
      payment_method: ["card", "wallet", "cash", "instapay", "paymob"],
      payment_status: [
        "pending",
        "authorized",
        "captured",
        "failed",
        "refunded",
        "partially_refunded",
        "pending_review",
        "rejected",
      ],
      provider_onboarding_status: [
        "DRAFT",
        "SUBMITTED",
        "UNDER_REVIEW",
        "NEEDS_CHANGES",
        "APPROVED",
        "REJECTED",
        "SUSPENDED",
      ],
      ticket_status: ["open", "pending", "resolved", "closed"],
      verification_status: ["pending", "approved", "rejected", "expired", "renewal_required"],
    },
  },
} as const;
