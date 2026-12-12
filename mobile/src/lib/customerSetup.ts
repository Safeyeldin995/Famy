import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import type { AddressInput } from "./bookingQueries";
import {
  ADDRESSES_QUERY_ROOT,
  ADDRESS_QUERY_ROOT,
  DEFAULT_ADDRESS_QUERY_ROOT,
} from "@shared/db/address-query-keys";

/** Name-only save for profile edits: the address is left as it is. */
export function useSaveCustomerName() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError || !user) throw userError ?? new Error("NO_USER");
      const { error } = await supabase
        .from("profiles")
        .update({ full_name: name.trim() })
        .eq("id", user.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-profile"] }),
  });
}

export function useSaveCustomerSetup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      address: AddressInput;
      addressId?: string;
      contactPhone?: string;
    }) => {
      const { data, error } = await supabase.rpc("save_customer_setup", {
        p_full_name: input.name.trim(),
        p_address: input.address,
        p_address_id: input.addressId ?? null,
        p_contact_phone: input.contactPhone ?? null,
      });
      if (error) throw error; // Never fall back to two non-atomic client writes.
      return data as string;
    },
    onSuccess: async () => {
      await Promise.all(
        ["my-profile", ADDRESSES_QUERY_ROOT, ADDRESS_QUERY_ROOT, DEFAULT_ADDRESS_QUERY_ROOT].map(
          (key) => qc.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
}
