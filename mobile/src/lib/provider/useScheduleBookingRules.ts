import { useEffect, useRef, useState } from "react";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { readFailed } from "@shared/query/readPolicy";
import {
  mergeProviderBookingRulesFromServer,
  providerBookingRulesNumericPatch,
  readProviderBookingRules,
  type BookingRuleKey,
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
  const rulesTouchedRef = useRef(new Set<BookingRuleKey>());
  const loadedRules = readProviderBookingRules(provider);
  const rulesReady = loadedRules !== null && rulesBaseline !== null;
  const rulesBusy =
    updateProv.isPending || !provider?.id || !rulesReady || !rules || !rulesBaseline;
  const showRulesError =
    readFailed(providerQ) || (!providerQ.isLoading && !!provider && !loadedRules);

  useEffect(() => {
    if (!provider) return;
    const loaded = readProviderBookingRules(provider);
    if (!loaded) return;
    const touched = rulesTouchedRef.current;
    setRulesBaseline(loaded);
    setRules((current) => mergeProviderBookingRulesFromServer(loaded, current, touched));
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
    for (const key of Object.keys(savePatch) as BookingRuleKey[]) {
      rulesTouchedRef.current.add(key);
    }
    setRules(next);
    updateProv.mutate(savePatch, {
      onSuccess: () => {
        rulesTouchedRef.current.clear();
        setRulesBaseline(next);
      },
      onError: () => {
        rulesTouchedRef.current.clear();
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