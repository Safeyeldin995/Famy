import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { aggregateProviderEarnings } from "@shared/earnings/aggregateProviderEarnings";
import { withCustomerParties } from "./parties";
import {
  attachProviderBookingPayments,
  fetchProviderBookingsPaymentMap,
} from "@shared/provider/fetchProviderBookingsPayments";
import { queryMyProvider, type MyProviderQueryDeps } from "@shared/provider/fetchMyProvider";
import {
  MY_PROVIDER_MOBILE_SELECT,
  type MyProviderMobile,
} from "@shared/provider/myProviderSelect";

function myProviderQueryDeps(): MyProviderQueryDeps {
  return {
    getUserId: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      return session?.user?.id ?? null;
    },
    load: (userId, select) =>
      supabase.from("providers").select(select).eq("profile_id", userId).maybeSingle(),
  };
}

export function useMyProvider() {
  return useQuery({
    queryKey: ["my-provider"],
    queryFn: (): Promise<MyProviderMobile | null> =>
      queryMyProvider<MyProviderMobile | null>(myProviderQueryDeps(), MY_PROVIDER_MOBILE_SELECT),
  });
}

export function useUpdateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { error } = await supabase.from("providers").update(patch).eq("profile_id", user.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider"] });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider"] });
    },
  });
}

export function useProNotifications() {
  return useQuery({
    queryKey: ["pro-notifications"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useProUnreadNotificationCount() {
  return useQuery({
    queryKey: ["pro-notifications", "unread-count"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .is("read_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useProviderBookings(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-bookings", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `*, service:services(*, category:categories(slug)), customer:profiles!bookings_customer_id_fkey(full_name, avatar_url, phone), location:booking_locations(*), children:booking_children(*)`,
        )
        .eq("provider_id", providerId!)
        .order("start_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      const base = await withCustomerParties(data ?? []);
      const ids = base.map((row) => row.id);
      const { loaded, byBookingId } = await fetchProviderBookingsPaymentMap(supabase, ids);
      return attachProviderBookingPayments(base, loaded, byBookingId);
    },
  });
}

export function useProviderBooking(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ["provider-booking", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `*, service:services(*, category:categories(*)), customer:profiles!bookings_customer_id_fkey(full_name, avatar_url, phone), location:booking_locations(*), requirement_choices:booking_requirement_selections(*), family_member:booking_family_member_snapshots(*), children:booking_children(*), elder:booking_elders(*)`,
        )
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return data ? (await withCustomerParties([data]))[0] : data;
    },
  });
}

export function useProviderUpdateBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
      noShowParty,
    }: {
      id: string;
      status: string;
      reason?: string;
      noShowParty?: "customer" | "provider";
    }) => {
      const patch: Record<string, unknown> = { status };
      if (status === "cancelled" && reason) patch.cancellation_reason = reason;
      if (status === "no_show") {
        patch.no_show_party = noShowParty;
        if (reason) patch.no_show_reason = reason;
      }
      const { error } = await supabase.from("bookings").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["provider-bookings"] });
      qc.invalidateQueries({ queryKey: ["provider-booking", vars.id] });
      qc.invalidateQueries({ queryKey: ["provider-earnings"] });
      qc.invalidateQueries({ queryKey: ["payment", vars.id] });
    },
  });
}

export function useProviderEarnings(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-earnings", providerId],
    queryFn: async () => {
      const { data: bookings, error } = await supabase
        .from("bookings")
        .select(
          "id, price_subtotal, price_extras_total, price_travel_fee, price_provider_net, price_commission_percent, price_commission_amount, start_at, status, payments(status, amount, captured_at)",
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return aggregateProviderEarnings(bookings ?? []);
    },
  });
}

export function useProviderAvailability(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-availability", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("availability_rules")
        .select("*")
        .eq("provider_id", providerId!)
        .order("weekday");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useReplaceAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      rules,
    }: {
      providerId: string;
      rules: { weekday: number; start_time: string; end_time: string }[];
    }) => {
      const { error } = await supabase.rpc("replace_provider_availability", {
        p_provider_id: providerId,
        p_rules: rules,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-availability", vars.providerId] }),
  });
}

export function useProviderVacations(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-vacations", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_vacations")
        .select("id, start_date, end_date, reason")
        .eq("provider_id", providerId!)
        .order("start_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAddVacation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      providerId: string;
      start_date: string;
      end_date: string;
      reason?: string;
    }) => {
      const { error } = await supabase.from("provider_vacations").insert({
        provider_id: input.providerId,
        start_date: input.start_date,
        end_date: input.end_date,
        reason: input.reason || null,
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) =>
      qc.invalidateQueries({ queryKey: ["provider-vacations", input.providerId] }),
  });
}

export function useDeleteVacation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; providerId: string }) => {
      const { error } = await supabase.from("provider_vacations").delete().eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: (_data, input) =>
      qc.invalidateQueries({ queryKey: ["provider-vacations", input.providerId] }),
  });
}

export function useProviderExceptions(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-exceptions", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("availability_exceptions")
        .select("id, date, reason, is_blocked")
        .eq("provider_id", providerId!)
        .order("date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAddException() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { providerId: string; date: string; reason?: string }) => {
      const { error } = await supabase.from("availability_exceptions").insert({
        provider_id: input.providerId,
        date: input.date,
        is_blocked: true,
        reason: input.reason || null,
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) =>
      qc.invalidateQueries({ queryKey: ["provider-exceptions", input.providerId] }),
  });
}

export function useDeleteException() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; providerId: string }) => {
      const { error } = await supabase.from("availability_exceptions").delete().eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: (_data, input) =>
      qc.invalidateQueries({ queryKey: ["provider-exceptions", input.providerId] }),
  });
}

export function useMyProviderServices(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["my-provider-services", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_services")
        .select(
          "service_id, price_override, status, reviewed_at, service:services(id, name_en, name_ar, is_active)",
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}
