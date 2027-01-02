import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  useBookableServiceIds,
  useDefaultAddress,
  useApprovedTeachingCapabilities,
} from "@/lib/queries";
import { useAvailableSlots, useProviderBookingSettings } from "@/lib/bookingQueries";
import { filterFixedStartSlots, isFixedPackage } from "@shared/pricing/servicePackages";
import { nextProviderScanDay } from "@shared/booking/providerNextSlot";
import { providerDecisionNextSlotLine } from "@shared/booking/providerDecisionNextSlot";
import {
  providerProfileHighlightService,
  providerProfilePriceLine,
  providerProfileQualificationLine,
} from "@shared/booking/providerProfileDecision";
import { formatEGP } from "@shared/format/egp";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { customerStyle } from "@/ui/customer/Primitives";
import { isTutoringCategorySlug } from "@shared/tutoring/teachingCapabilities";
import { capabilitySessionPriceFromOption } from "@shared/tutoring/capabilitySessionPrice";
import type { ServiceDeliveryMode } from "@shared/online/serviceMode";

type ServiceRow = {
  price_override: number | null;
  service: {
    id: string;
    name_ar?: string | null;
    name_en?: string | null;
    category?: { slug?: string | null } | null;
    duration_min?: number | null;
    fixed_start_time?: string | null;
    pricing_model?: string | null;
  };
};

export function ProviderBookingDecision({
  providerId,
  services,
  preferredServiceId,
  hourlyRate,
  showPrice = true,
  priceOnly = false,
  serviceMode = "in_person",
}: {
  providerId: string;
  services: ServiceRow[];
  preferredServiceId?: string | null;
  hourlyRate: number;
  serviceMode?: ServiceDeliveryMode;
  /** When false, price line is omitted (shown in sticky footer instead). */
  showPrice?: boolean;
  /** Footer strip: render only the price line. */
  priceOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const address = useDefaultAddress();
  const row = providerProfileHighlightService(services, preferredServiceId);
  const bookable = useBookableServiceIds(providerId, address.data?.id);
  const caps = useApprovedTeachingCapabilities(providerId, row?.service.id);
  const capability = caps.data?.[0] ?? null;
  const fixed = row ? isFixedPackage(row.service) : false;
  const tutoring = isTutoringCategorySlug(row?.service.category?.slug);
  const duration = capability
    ? capability.durationMin
    : fixed
      ? Number(row?.service.duration_min ?? 60)
      : 120;
  const [scanDate, setScanDate] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const settings = useProviderBookingSettings(providerId, {
    serviceId: row?.service.id ?? null,
    addressId: address.data?.id ?? null,
  });
  const slots = useAvailableSlots(providerId, settings.isSuccess ? scanDate : null, duration, {
    serviceId: row?.service.id,
    addressId: address.data?.id ?? null,
    // Same Cairo wall-time grid and lead-time filter as the booking slot picker.
    cairoTime: true,
    fixedStartTime: fixed ? row?.service.fixed_start_time : null,
  });
  const available = useMemo(
    () => (row ? filterFixedStartSlots(slots.data ?? [], row.service) : []),
    [row, slots.data],
  );
  useEffect(() => {
    if (!settings.isSuccess) return;
    const next = nextProviderScanDay(scanDate, settings.data?.max_advance_days ?? 12, {
      loading: slots.isLoading || slots.isFetching,
      slotCount: available.length,
    });
    if (next) setScanDate(next);
  }, [
    scanDate,
    settings.data?.max_advance_days,
    available.length,
    slots.isLoading,
    slots.isFetching,
  ]);

  if (!row) return null;
  const price = providerProfilePriceLine(row, lang, t, {
    hourlyRate,
    bookableRate: bookable.data?.get(row.service.id) ?? null,
    capability: tutoring ? capability : null,
    serviceMode,
  });
  const qualification = providerProfileQualificationLine(row, caps.data ?? [], lang, t);
  const when = providerDecisionNextSlotLine({
    slot: available[0],
    settingsReady: settings.isSuccess,
    slotsReady: slots.isSuccess && !slots.isLoading && !slots.isFetching,
    settingsErrored: settings.isError,
    slotsErrored: slots.isError,
    language: lang,
    cairoTime: true,
    t,
  });

  if (priceOnly) {
    // The footer shows the price only; the lesson length lives in the page body.
    if (tutoring && capability) {
      return (
        <Text size="xxl" weight="heavy" numberOfLines={1}>
          {t("providerPage.sessionPrice", {
            price: formatEGP(
              capabilitySessionPriceFromOption(capability, serviceMode),
              undefined,
              lang,
            ),
          })}
        </Text>
      );
    }
    return (
      <Text size="xxl" weight="heavy" numberOfLines={1}>
        {price}
      </Text>
    );
  }
  return (
    <View style={[customerStyle.card, { gap: space.sm }]}>
      {showPrice ? (
        <>
          <Text size="caption" tone="muted" weight="bold">
            {t("providerPage.decisionPrice")}
          </Text>
          <Text weight="bold">{price}</Text>
        </>
      ) : null}
      {tutoring && capability ? (
        <Text size="sm" tone="muted">
          {t("providerPage.sessionMinutes", { minutes: String(capability.durationMin) })}
        </Text>
      ) : null}
      {when ? <Text>{when}</Text> : null}
      {qualification ? (
        <Text size="sm" tone="muted">
          {qualification}
        </Text>
      ) : null}
    </View>
  );
}
