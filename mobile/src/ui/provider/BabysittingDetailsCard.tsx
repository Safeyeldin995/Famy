import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { Baby } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { joinUiParts } from "@shared/format/uiJoin";
import { formatEgyptPhoneInternationalDisplay } from "@shared/otp/normalizePhone";
import { memberAgeTranslation } from "@shared/familyMemberAge";
import { proCard } from "./cards";
import {
  babysittingCardFooterLines,
  babysittingSpecialNeedsLabelKey,
  shouldShowBabysittingDetailsCard,
  parseStoredBabysittingDetails,
  type StoredBabysittingDetails,
} from "@shared/booking/babysittingDetails";

type ChildRow = {
  position: number;
  full_name: string | null;
  date_of_birth: string | null;
  allergies: string | null;
  medical_notes: string | null;
  special_needs: boolean;
  special_needs_note: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  gender?: string | null;
};

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={proCard.row}>
      <Text tone="muted" size="sm" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text weight="bold" size="sm" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

/**
 * What the parent asked for, and each child. Names and health notes come from
 * booking_children, which the sitter can read only once she has the booking;
 * before that she sees each child's age group and the special-needs flag.
 */
export function BabysittingDetailsCard({
  details,
  childCount,
  children,
  status,
  supervisionMode,
}: {
  details: unknown;
  childCount: number | null | undefined;
  children: ChildRow[] | null | undefined;
  status: string;
  supervisionMode?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const parsed: StoredBabysittingDetails = parseStoredBabysittingDetails(details);
  const rows = [...(children ?? [])].sort((a, b) => a.position - b.position);
  const summary = parsed?.children ?? [];
  const count = Math.max(childCount ?? 1, rows.length, summary.length, 1);
  if (
    !shouldShowBabysittingDetailsCard({
      parsed,
      childCount,
      childrenLength: rows.length,
      supervisionMode,
    })
  ) {
    return null;
  }

  const footer = babysittingCardFooterLines(parsed, supervisionMode, t, (parts) =>
    joinUiParts(parts, i18n.language),
  );

  return (
    <View style={{ gap: space.sm }} nativeID="pro-babysitting-details">
      <View style={proCard.row}>
        <Baby size={16} color={colors.brand} />
        <Text weight="bold" style={{ flex: 1 }}>
          {t("babysittingBooking.detailsTitle")}
        </Text>
        <Text tone="muted" size="sm">
          {t("babysittingBooking.childrenCount", { count })}
        </Text>
      </View>
      {!rows.length && summary.length > 0 ? (
        <Text size="sm" weight="bold">
          {t("babysittingBooking.recipientTitle")}
        </Text>
      ) : null}
      {rows.length
        ? rows.map((child) => {
            const age = child.date_of_birth
              ? memberAgeTranslation(child.date_of_birth)
              : { key: "memberAge.unknown", count: 0 };
            return (
              <View
                key={child.position}
                style={{
                  gap: 4,
                  paddingVertical: space.xs,
                  borderTopWidth: 1,
                  borderTopColor: colors.border,
                }}
              >
                <Text weight="bold">
                  {joinUiParts(
                    [
                      child.full_name ??
                        t("babysittingBooking.childLine", { position: child.position }),
                      t(age.key, { count: age.count }),
                    ],
                    i18n.language,
                  )}
                </Text>
                {child.special_needs ? (
                  <Text size="sm" tone="brand" weight="bold">
                    {t(babysittingSpecialNeedsLabelKey(child.gender))}
                  </Text>
                ) : null}
                {child.special_needs_note ? (
                  <Text size="sm">
                    {t("babysittingBooking.specialNoteLine", { value: child.special_needs_note })}
                  </Text>
                ) : null}
                {child.allergies ? (
                  <Text size="sm">
                    {t("babysittingBooking.allergies", { value: child.allergies })}
                  </Text>
                ) : null}
                {child.medical_notes ? (
                  <Text size="sm">
                    {t("babysittingBooking.medical", { value: child.medical_notes })}
                  </Text>
                ) : null}
                {child.emergency_contact_phone ? (
                  <Text size="sm">
                    {t("babysittingBooking.emergency", {
                      value: joinUiParts(
                        [
                          child.emergency_contact_name ?? "",
                          formatEgyptPhoneInternationalDisplay(child.emergency_contact_phone),
                        ].filter(Boolean),
                        i18n.language,
                      ),
                    })}
                  </Text>
                ) : null}
              </View>
            );
          })
        : summary.map((child, index) => (
            <View
              key={child.position ?? index}
              style={{
                gap: 4,
                paddingVertical: space.xs,
                borderTopWidth: 1,
                borderTopColor: colors.border,
              }}
            >
              <Text weight="bold">
                {joinUiParts(
                  [
                    t("babysittingBooking.childLine", { position: child.position ?? index + 1 }),
                    child.age_group ? t(`babysittingBooking.ageGroups.${child.age_group}`) : "",
                  ].filter(Boolean),
                  i18n.language,
                )}
              </Text>
              {child.special_needs ? (
                <Text size="sm" tone="brand" weight="bold">
                  {t("babysittingBooking.specialYes")}
                </Text>
              ) : null}
            </View>
          ))}
      {!rows.length && status === "pending" ? (
        <Text size="sm" tone="muted">
          {t("babysittingBooking.namesAfterConfirm")}
        </Text>
      ) : null}
      {footer.map((row) => (
        <Line key={row.label} label={row.label} value={row.value} />
      ))}
    </View>
  );
}