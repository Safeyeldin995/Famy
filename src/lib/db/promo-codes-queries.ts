/**
 * Admin-configurable promo codes data layer.
 * RLS: promo_codes has no customer-facing SELECT policy at all — the full
 * inventory is never exposed. Customers only ever learn the outcome of a
 * single code via the validate_promo_code() RPC. Admin has full CRUD via
 * promo_codes_admin_all. See migration 20260714150000_secure_promo_codes.sql.
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export type DiscountType = 'fixed' | 'percentage';
export type ApplicableScope = 'all' | 'categories' | 'services';
/** Which bookings a code applies to; combines with ApplicableScope. */
export type ApplicableMode = 'all' | 'online' | 'in_person';
export type PromoBookingMode = 'online' | 'in_person';

/** True when a featured/validated code fits a booking of this mode. */
export function promoFitsMode(
  applicableMode: ApplicableMode | null | undefined,
  bookingMode: PromoBookingMode,
): boolean {
  return !applicableMode || applicableMode === 'all' || applicableMode === bookingMode;
}

export type PromoCodeRow = {
  id: string;
  code: string;
  description_en: string | null;
  description_ar: string | null;
  discount_type: DiscountType;
  discount_value: number;
  maximum_discount: number | null;
  minimum_booking_amount: number;
  starts_at: string | null;
  expires_at: string | null;
  total_usage_limit: number | null;
  usage_limit_per_customer: number | null;
  usage_count: number;
  first_booking_only: boolean;
  applicable_scope: ApplicableScope;
  applicable_mode: ApplicableMode;
  is_active: boolean;
  is_featured: boolean;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type FeaturedPromoCode = {
  id: string;
  code: string;
  description_en: string | null;
  description_ar: string | null;
  discount_type: DiscountType;
  discount_value: number;
  minimum_booking_amount: number;
  expires_at: string | null;
  applicable_mode: ApplicableMode;
};

export type PromoCodeInput = {
  code: string;
  description_en: string | null;
  description_ar: string | null;
  discount_type: DiscountType;
  discount_value: number;
  maximum_discount: number | null;
  minimum_booking_amount: number;
  starts_at: string | null;
  expires_at: string | null;
  total_usage_limit: number | null;
  usage_limit_per_customer: number | null;
  first_booking_only: boolean;
  applicable_scope: ApplicableScope;
  applicable_mode: ApplicableMode;
  is_active: boolean;
  is_featured: boolean;
};

function invalidateAll(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['admin', 'promo-codes'] });
}

/** Admin: every promo code regardless of status, newest first. */
export function useAdminPromoCodes() {
  return useQuery({
    queryKey: ['admin', 'promo-codes'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('promo_codes')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as PromoCodeRow[];
    },
  });
}

export function useCreatePromoCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: PromoCodeInput) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from('promo_codes')
        .insert({ ...input, created_by: user?.id ?? null } as any)
        .select()
        .single();
      if (error) throw error;
      return data as unknown as PromoCodeRow;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useUpdatePromoCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Partial<PromoCodeInput>) => {
      const { data, error } = await supabase.from('promo_codes').update(patch as any).eq('id', id).select().single();
      if (error) throw error;
      return data as PromoCodeRow;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useSetPromoCodeActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { data, error } = await supabase.from('promo_codes').update({ is_active: active }).eq('id', id).select('is_active').single();
      if (error) throw error;
      if (data.is_active !== active) throw new Error('Promo code active status did not persist.');
    },
    onSuccess: () => invalidateAll(qc),
  });
}

/** Category/service scope for one promo code, admin-only. */
export function usePromoCodeScope(promoCodeId: string | null) {
  return useQuery({
    enabled: !!promoCodeId,
    queryKey: ['admin', 'promo-codes', promoCodeId, 'scope'],
    queryFn: async () => {
      const [categories, services] = await Promise.all([
        supabase.from('promo_code_categories').select('category_id').eq('promo_code_id', promoCodeId!),
        supabase.from('promo_code_services').select('service_id').eq('promo_code_id', promoCodeId!),
      ]);
      if (categories.error) throw categories.error;
      if (services.error) throw services.error;
      return {
        categoryIds: (categories.data ?? []).map((r) => r.category_id),
        serviceIds: (services.data ?? []).map((r) => r.service_id),
      };
    },
  });
}

/** Category/service scope of every promo code, for the admin list (admin-only). */
export function useAllPromoCodeScopes() {
  return useQuery({
    queryKey: ['admin', 'promo-codes', 'all-scopes'],
    queryFn: async () => {
      const [categories, services] = await Promise.all([
        supabase.from('promo_code_categories').select('promo_code_id, category_id'),
        supabase.from('promo_code_services').select('promo_code_id, service_id'),
      ]);
      if (categories.error) throw categories.error;
      if (services.error) throw services.error;
      const byPromo = new Map<string, { categoryIds: string[]; serviceIds: string[] }>();
      const entry = (id: string) => {
        let e = byPromo.get(id);
        if (!e) {
          e = { categoryIds: [], serviceIds: [] };
          byPromo.set(id, e);
        }
        return e;
      };
      for (const r of categories.data ?? []) entry(r.promo_code_id).categoryIds.push(r.category_id);
      for (const r of services.data ?? []) entry(r.promo_code_id).serviceIds.push(r.service_id);
      return byPromo;
    },
  });
}

/** Replaces the full scope set for a promo code in one call (admin-only). */
export function useSetPromoCodeScope() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ promoCodeId, categoryIds, serviceIds }: { promoCodeId: string; categoryIds: string[]; serviceIds: string[] }) => {
      const { error } = await (supabase.rpc as any)('admin_set_promo_code_scope', {
        p_promo_code_id: promoCodeId,
        p_category_ids: categoryIds,
        p_service_ids: serviceIds,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['admin', 'promo-codes', vars.promoCodeId, 'scope'] });
      qc.invalidateQueries({ queryKey: ['admin', 'promo-codes', 'all-scopes'] });
    },
  });
}

export type PromoValidationResult =
  | { ok: true; promo_code_id: string; code: string; discount_type: DiscountType; discount_value: number; discount_amount: number; description_en: string | null; description_ar: string | null }
  | { ok: false; reason: string };

/** Customer-facing: featured promo codes via narrow SECURITY DEFINER RPC. */
export function useFeaturedPromoCodes() {
  return useQuery({
    queryKey: ['featured-promo-codes'],
    queryFn: async () => {
      // Guests may open /home; the offers are for signed-in customers.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return [];
      const { data, error } = await supabase.rpc('get_active_featured_promo_codes');
      if (error) throw error;
      return (data ?? []) as FeaturedPromoCode[];
    },
  });
}

/** Customer-facing: validates a single code server-side. Never exposes the
 * broader promo inventory — see validate_promo_code() in the migration. */
export async function validatePromoCode(
  code: string,
  serviceId: string | null,
  subtotal: number,
  serviceMode: PromoBookingMode,
): Promise<PromoValidationResult> {
  const { data, error } = await supabase.rpc('validate_promo_code', {
    p_code: code,
    p_service_id: serviceId as any,
    p_subtotal: subtotal,
    p_service_mode: serviceMode,
  });
  if (error) throw error;
  return data as unknown as PromoValidationResult;
}

export type PromoRedemptionRow = {
  id: string;
  promo_code_id: string;
  booking_id: string;
  discount_amount: number;
  redeemed_at: string;
  bookings: {
    promo_code: string | null;
    promo_description_en: string | null;
    promo_description_ar: string | null;
  } | null;
};

/** Customer-facing: this customer's own redemption history only (RLS-enforced). */
export function useMyPromoRedemptions() {
  return useQuery({
    queryKey: ['my-promo-redemptions'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from('promo_code_redemptions')
        .select('id, promo_code_id, booking_id, discount_amount, redeemed_at, bookings(promo_code, promo_description_en, promo_description_ar)')
        .eq('customer_id', user.id)
        .order('redeemed_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PromoRedemptionRow[];
    },
  });
}
