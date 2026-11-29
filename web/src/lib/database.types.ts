/**
 * Database type definitions for shopSmsReserv
 * 
 * NOTE: This file can be regenerated using:
 *   supabase gen types typescript --project-id <project-id> > src/lib/database.types.ts
 * 
 * For now, these types are manually maintained based on the migration files.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      app_settings: {
        Row: {
          shop_id: string;
          created_at: string;
          updated_at: string;
          reservation_deadline_hours: number;
          customer_same_day_lead_minutes: number;
          customer_slot_interval_minutes: number;
          default_slot_duration_minutes: number;
          default_open_time: string;
          default_close_time: string;
          default_lunch_enabled: boolean;
          default_lunch_start: string | null;
          default_lunch_end: string | null;
          reservation_daily_limit: number | null;
          reservation_hourly_limit: number | null;
          reservation_limit_mode: "daily" | "hourly" | "both" | null;
          headcount_hourly_limit_mode: "per_reservation" | "per_person";
          default_closed_weekdays: number[];
          shop_hours_configured: boolean;
        };
        Insert: {
          shop_id?: string;
          created_at?: string;
          updated_at?: string;
          reservation_deadline_hours?: number;
          customer_same_day_lead_minutes?: number;
          customer_slot_interval_minutes?: number;
          default_slot_duration_minutes?: number;
          default_open_time?: string;
          default_close_time?: string;
          default_lunch_enabled?: boolean;
          default_lunch_start?: string | null;
          default_lunch_end?: string | null;
          reservation_daily_limit?: number | null;
          reservation_hourly_limit?: number | null;
          reservation_limit_mode?: "daily" | "hourly" | "both" | null;
          headcount_hourly_limit_mode?: "per_reservation" | "per_person";
          default_closed_weekdays?: number[];
          shop_hours_configured?: boolean;
        };
        Update: {
          shop_id?: string;
          created_at?: string;
          updated_at?: string;
          reservation_deadline_hours?: number;
          customer_same_day_lead_minutes?: number;
          customer_slot_interval_minutes?: number;
          default_slot_duration_minutes?: number;
          default_open_time?: string;
          default_close_time?: string;
          default_lunch_enabled?: boolean;
          default_lunch_start?: string | null;
          default_lunch_end?: string | null;
          reservation_daily_limit?: number | null;
          reservation_hourly_limit?: number | null;
          reservation_limit_mode?: "daily" | "hourly" | "both" | null;
          headcount_hourly_limit_mode?: "per_reservation" | "per_person";
          default_closed_weekdays?: number[];
          shop_hours_configured?: boolean;
        };
      };
      admin_allowed_ips: {
        Row: {
          ip: string;
          created_at: string;
          updated_at: string;
          device_fingerprint: string | null;
          staff_id: string | null;
        };
        Insert: {
          ip: string;
          created_at?: string;
          updated_at?: string;
          device_fingerprint?: string | null;
          staff_id?: string | null;
        };
        Update: {
          ip?: string;
          created_at?: string;
          updated_at?: string;
          device_fingerprint?: string | null;
          staff_id?: string | null;
        };
      };
      staff: {
        Row: {
          id: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          shop_id: string;
          name: string;
          role: "manager" | "staff";
          auth_user_id: string | null;
        };
        Insert: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          shop_id?: string;
          name: string;
          role: "manager" | "staff";
          auth_user_id?: string | null;
        };
        Update: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          shop_id?: string;
          name?: string;
          role?: "manager" | "staff";
          auth_user_id?: string | null;
        };
      };
      treatments: {
        Row: {
          id: string;
          created_at: string;
          updated_at: string;
          name: string;
          description: string;
          duration_minutes: number;
          quantity_unit: "minute" | "headcount" | "none";
          quantity_value: number | null;
          slot_duration_minutes: number | null;
          parent_id: string | null;
          allows_guest_count_input: boolean;
          price_yen: number;
          sort_order: number;
        };
        Insert: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          name: string;
          description?: string;
          duration_minutes: number;
          quantity_unit: "minute" | "headcount" | "none";
          quantity_value: number | null;
          slot_duration_minutes: number | null;
          parent_id?: string | null;
          allows_guest_count_input?: boolean;
          price_yen: number;
          sort_order?: number;
        };
        Update: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          name?: string;
          description?: string;
          duration_minutes?: number;
          quantity_unit?: "minute" | "headcount" | "none";
          quantity_value?: number | null;
          slot_duration_minutes?: number | null;
          parent_id?: string | null;
          allows_guest_count_input?: boolean;
          price_yen?: number;
          sort_order?: number;
        };
      };
      business_days: {
        Row: {
          day: string;
          created_at: string;
          updated_at: string;
          status: "open" | "holiday" | "closed";
          staff_id: string | null;
        };
        Insert: {
          day: string;
          created_at?: string;
          updated_at?: string;
          status: "open" | "holiday" | "closed";
          staff_id?: string | null;
        };
        Update: {
          day?: string;
          created_at?: string;
          updated_at?: string;
          status?: "open" | "holiday" | "closed";
          staff_id?: string | null;
        };
      };
      business_hours_overrides: {
        Row: {
          day: string;
          created_at: string;
          updated_at: string;
          open_time: string;
          close_time: string;
          lunch_enabled: boolean;
          lunch_start: string | null;
          lunch_end: string | null;
          staff_id: string | null;
        };
        Insert: {
          day: string;
          created_at?: string;
          updated_at?: string;
          open_time: string;
          close_time: string;
          lunch_enabled?: boolean;
          lunch_start?: string | null;
          lunch_end?: string | null;
          staff_id?: string | null;
        };
        Update: {
          day?: string;
          created_at?: string;
          updated_at?: string;
          open_time?: string;
          close_time?: string;
          lunch_enabled?: boolean;
          lunch_start?: string | null;
          lunch_end?: string | null;
          staff_id?: string | null;
        };
      };
      reservation_limit_overrides: {
        Row: {
          shop_id: string;
          day: string;
          staff_id: string;
          daily_limit: number | null;
          hourly_limit: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          shop_id?: string;
          day: string;
          staff_id: string;
          daily_limit?: number | null;
          hourly_limit?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          shop_id?: string;
          day?: string;
          staff_id?: string;
          daily_limit?: number | null;
          hourly_limit?: number | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      line_users: {
        Row: {
          line_user_id: string;
          created_at: string;
          updated_at: string;
          channel_id: string | null;
          line_display_name: string | null;
          name: string | null;
          picture_url: string | null;
          is_friend: boolean;
          unfriended_at: string | null;
          reservation_suspended: boolean;
        };
        Insert: {
          line_user_id: string;
          created_at?: string;
          updated_at?: string;
          channel_id?: string | null;
          line_display_name?: string | null;
          name?: string | null;
          picture_url?: string | null;
          is_friend?: boolean;
          unfriended_at?: string | null;
          reservation_suspended?: boolean;
        };
        Update: {
          line_user_id?: string;
          created_at?: string;
          updated_at?: string;
          channel_id?: string | null;
          line_display_name?: string | null;
          name?: string | null;
          picture_url?: string | null;
          is_friend?: boolean;
          unfriended_at?: string | null;
          reservation_suspended?: boolean;
        };
      };
      line_channels: {
        Row: {
          shop_id: string;
          channel_id: string;
          channel_secret: string;
          channel_access_token: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          shop_id: string;
          channel_id: string;
          channel_secret: string;
          channel_access_token: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          shop_id?: string;
          channel_id?: string;
          channel_secret?: string;
          channel_access_token?: string;
          created_at?: string;
          updated_at?: string;
        };
      };
      reservations: {
        Row: {
          id: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          user_name: string;
          line_user_id: string;
          line_display_name: string | null;
          treatment_id: string | null;
          treatment_name_snapshot: string;
          treatment_duration_minutes_snapshot: number;
          treatment_quantity_snapshot: string;
          treatment_price_yen_snapshot: number;
          start_at: string;
          end_at: string;
          via: "web" | "phone" | "admin";
          arrived_at: string | null;
          cancel_token: string | null;
          slot_consumption: number;
          replaces_reservation_id: string | null;
          replaced_by_reservation_id: string | null;
        };
        Insert: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          user_name: string;
          line_user_id: string;
          line_display_name?: string | null;
          treatment_id: string;
          start_at: string;
          via?: "web" | "phone" | "admin";
          arrived_at?: string | null;
          cancel_token?: string | null;
          slot_consumption?: number;
          replaces_reservation_id?: string | null;
          replaced_by_reservation_id?: string | null;
        };
        Update: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          user_name?: string;
          line_user_id?: string;
          line_display_name?: string | null;
          treatment_id?: string;
          start_at?: string;
          via?: "web" | "phone" | "admin";
          arrived_at?: string | null;
          cancel_token?: string | null;
          slot_consumption?: number;
          replaces_reservation_id?: string | null;
          replaced_by_reservation_id?: string | null;
        };
      };
      reservation_treatment_items: {
        Row: {
          id: string;
          created_at: string;
          reservation_id: string;
          treatment_id: string;
          parent_treatment_id: string | null;
          treatment_name_snapshot: string;
          treatment_price_yen_snapshot: number;
          treatment_quantity_snapshot: string;
          guest_count: number | null;
          sort_order: number;
        };
        Insert: {
          id?: string;
          created_at?: string;
          reservation_id: string;
          treatment_id: string;
          parent_treatment_id?: string | null;
          treatment_name_snapshot?: string;
          treatment_price_yen_snapshot?: number;
          treatment_quantity_snapshot?: string;
          guest_count?: number | null;
          sort_order?: number;
        };
        Update: {
          id?: string;
          created_at?: string;
          reservation_id?: string;
          treatment_id?: string;
          parent_treatment_id?: string | null;
          treatment_name_snapshot?: string;
          treatment_price_yen_snapshot?: number;
          treatment_quantity_snapshot?: string;
          guest_count?: number | null;
          sort_order?: number;
        };
      };
      customer_action_counters: {
        Row: {
          line_user_id: string;
          created_at: string;
          updated_at: string;
          reset_at: string | null;
          cancel_count: number;
          change_count: number;
        };
        Insert: {
          line_user_id: string;
          created_at?: string;
          updated_at?: string;
          reset_at?: string | null;
          cancel_count?: number;
          change_count?: number;
        };
        Update: {
          line_user_id?: string;
          created_at?: string;
          updated_at?: string;
          reset_at?: string | null;
          cancel_count?: number;
          change_count?: number;
        };
      };
    };
    Functions: {
      mark_arrived_and_reset_counts: {
        Args: {
          p_reservation_id: string;
        };
        Returns: void;
      };
      list_customers_cancel_count_at_least: {
        Args: {
          p_min_count: number;
        };
        Returns: {
          line_user_id: string;
          name: string | null;
          line_display_name: string | null;
          cancel_count: number;
          last_arrived_at: string | null;
          reservation_suspended: boolean;
        }[];
      };
      set_line_user_reservation_suspended: {
        Args: {
          p_line_user_id: string;
          p_suspended: boolean;
        };
        Returns: void;
      };
    };
  };
}

