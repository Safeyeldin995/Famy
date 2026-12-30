import { useEffect, useRef, useState } from "react";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { readFailed } from "@shared/query/readPolicy";
import {
  providerBookingRulesNumericPatch,
  readProviderBookingRules,
  type ProviderBookingRules,
} from "@shared/provider/providerBookingRules";
import type { MyProviderMobile } from "@shared/provider/myProviderSelect";

type ProviderQuery = Pick<
  UseQueryResult<MyProviderMobile | null>,
  "data" | "isLoading" | "isError" | "refetch"
>;

type UpdateMutation = Pick<
  UseMutationResult<void, Error, Record<string, unknown>>,
  "mutate" | "isPending"
>;

export function useScheduleBookingRules(
  providerQ: ProviderQuery,
  updateProv: UpdateMutation,
  onSaveFailed: () => void,
) {
  const provider = providerQ.data;
  const [rules, setRules] = useState<ProviderBookingRules | null>(null);
  const [rulesBaseline, setRulesBaseline] = useState<ProviderBookingRules | null>(null);
  const rulesTouchedRef = useRef(false);
  const loadedRules = readProviderBookingRules(provider);
  const rulesReady = loadedRules !== null && rulesBaseline !== null;
  const rulesBusy =
    updateProv.isPending || !provider?.id || !rulesReady || !rules || !rulesBaseline;
  const showRulesError =
    readFailed(providerQ) || (!providerQ.isLoading && !!provider && !loadedRules);

  useEffect(() => {
    if (!provider || rulesTouchedRef.current) return;
    const loaded = readProviderBookingRules(provider);
    if (!loaded) return;
    setRules(loaded);
    setRulesBaseline(loaded);
  }, [
    provider?.id,
    provider?.buffer_minutes,
    provider?.min_notice_hours,
    provider?.max_advance_days,
  ]);

  const persistRules = (patch: Partial<ProviderBookingRules>) => {
    if (!rules || !rulesBaseline || !provider?.id || updateProv.isPending) return;
    const previous = rules;
    const next = { ...rules, ...patch };
    const savePatch = providerBookingRulesNumericPatch(rulesBaseline, next);
    if (!savePatch) return;
    rulesTouchedRef.current = true;
    setRules(next);
    updateProv.mutate(savePatch, {
      onSuccess: () => {
        rulesTouchedRef.current = false;
        setRulesBaseline(next);
      },
      onError: () => {
        rulesTouchedRef.current = false;
        setRules(previous);
        onSaveFailed();
      },
    });
  };

  return {
    rules,
    rulesBusy,
    persistRules,
    showRulesError,
    refetchProvider: () => void providerQ.refetch(),
  };
}
