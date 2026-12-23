import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { CompanionCareNotice } from "./ElderCareTypeLabel";
import { Text } from "../Text";
import { Field, ui } from "../Page";
import { colors, radius, selectionControl, space } from "../theme";
import {
  CAREGIVER_GENDER_PREFERENCE,
  HOME_PRESENCE,
  elderTasksForProvider,
  nursingAnswerLocked,
  settleElderCareAnswers,
  toggleElderTask,
  companionBlockedByNursing,
  type ElderCareAnswers,
  type ElderCareProviderType,
} from "@shared/booking/elderCareDetails";

export function Chip({
  label,
  selected,
  role,
  disabled = false,
  onPress,
}: {
  label: string;
  selected: boolean;
  role: "checkbox" | "radio";
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.choice,
        {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: space.xs,
        },
        selected && selectionControl.selected,
        pressed && ui.pressed,
        disabled && { opacity: 0.5 },
      ]}
    >
      {selected ? <Check size={16} color={colors.brand} /> : null}
      <Text weight="bold" tone={selected ? "brand" : "default"} style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ElderCareBookingDetails({
  serviceSlug,
  answers: rawAnswers,
  onAnswers,
  providerCareType = null,
}: {
  serviceSlug: string | null | undefined;
  answers: ElderCareAnswers;
  onAnswers: (next: ElderCareAnswers) => void;
  /** The chosen provider type: nursing tasks are for nurses, and a companion cannot take a nursing case. */
  providerCareType?: ElderCareProviderType | null;
}) {
  const { t } = useTranslation();
  const tasks = elderTasksForProvider(serviceSlug, providerCareType);
  const answers = settleElderCareAnswers(rawAnswers, serviceSlug, providerCareType);
  const change = (next: ElderCareAnswers) =>
    onAnswers(settleElderCareAnswers(next, serviceSlug, providerCareType));
  const nursingLocked = nursingAnswerLocked(answers, serviceSlug, providerCareType);

  return (
    <View style={{ gap: space.lg }} nativeID="elder-care-details">
      <View
        testID="elder-care-emergency-note"
        style={{
          padding: space.sm,
          borderRadius: radius.md,
          backgroundColor: colors.surface2,
        }}
      >
        <Text size="sm" tone="muted">
          {t("elderCareBooking.emergencyDisclaimer")}
        </Text>
      </View>
      <View style={{ gap: space.sm }} testID="elder-care-needs-nursing">
        <Text weight="bold">{t("elderCareBooking.needsNursingTitle")}</Text>
        <Text size="sm" tone="muted">
          {t("elderCareBooking.needsNursingHint")}
        </Text>
        <View style={ui.wrap}>
          {[true, false].map((value) => (
            <Chip
              key={String(value)}
              role="radio"
              selected={answers.needsNursing === value}
              label={t(
                value ? "elderCareBooking.needsNursingYes" : "elderCareBooking.needsNursingNo",
              )}
              disabled={nursingLocked && !value}
              onPress={() => change({ ...answers, needsNursing: value })}
            />
          ))}
        </View>
        {nursingLocked ? (
          <Text
            size="sm"
            tone="muted"
            testID="elder-care-nursing-locked"
            accessibilityLiveRegion="polite"
          >
            {t("elderCareBooking.nursingLocked")}
          </Text>
        ) : null}
        {companionBlockedByNursing(providerCareType, answers.needsNursing) ? (
          <Text
            tone="danger"
            size="sm"
            testID="elder-care-nurse-required"
            accessibilityLiveRegion="polite"
          >
            {t("elderCareBooking.nurseRequired")}
          </Text>
        ) : null}
      </View>
      {providerCareType === "companion" ? <CompanionCareNotice /> : null}
      <View style={{ gap: space.sm }}>
        <Text weight="bold">{t("elderCareBooking.tasksTitle")}</Text>
        <View style={ui.wrap}>
          {tasks.map((task) => (
            <Chip
              key={task}
              role="checkbox"
              label={t(`elderCareBooking.tasks.${task}`)}
              selected={answers.tasks.includes(task)}
              onPress={() => change({ ...answers, tasks: toggleElderTask(answers.tasks, task) })}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <Text weight="bold">{t("elderCareBooking.caregiverGenderTitle")}</Text>
        <View style={ui.wrap}>
          {CAREGIVER_GENDER_PREFERENCE.map((g) => (
            <Chip
              key={g}
              role="radio"
              label={t(`elderCareBooking.caregiverGender.${g}`)}
              selected={answers.caregiverGender === g}
              onPress={() => onAnswers({ ...answers, caregiverGender: g })}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <Text weight="bold">{t("elderCareBooking.homeTitle")}</Text>
        <View style={ui.wrap}>
          {HOME_PRESENCE.map((presence) => (
            <Chip
              key={presence}
              role="radio"
              label={t(`elderCareBooking.home.${presence}`)}
              selected={answers.homePresence === presence}
              onPress={() => onAnswers({ ...answers, homePresence: presence })}
            />
          ))}
        </View>
      </View>

      <View
        style={{
          gap: space.sm,
          padding: space.sm,
          borderRadius: radius.lg,
          backgroundColor: colors.surface2,
        }}
      >
        <Text weight="bold">{t("elderCareBooking.accessTitle")}</Text>
        <Field
          label={t("elderCareBooking.landmark")}
          value={answers.addressAccess.landmark}
          onChangeText={(landmark) =>
            onAnswers({
              ...answers,
              addressAccess: { ...answers.addressAccess, landmark },
            })
          }
        />
        <Field
          label={t("elderCareBooking.floor")}
          value={answers.addressAccess.floor}
          onChangeText={(floor) =>
            onAnswers({
              ...answers,
              addressAccess: { ...answers.addressAccess, floor },
            })
          }
        />
        <View style={ui.wrap}>
          {[
            { v: true as const, label: t("elderCareBooking.elevatorYes") },
            { v: false as const, label: t("elderCareBooking.elevatorNo") },
          ].map((row) => (
            <Chip
              key={String(row.v)}
              role="radio"
              label={row.label}
              selected={answers.addressAccess.hasElevator === row.v}
              onPress={() =>
                onAnswers({
                  ...answers,
                  addressAccess: { ...answers.addressAccess, hasElevator: row.v },
                })
              }
            />
          ))}
        </View>
      </View>
    </View>
  );
}
