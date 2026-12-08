import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { Text } from "../Text";
import { Field, ui } from "../Page";
import { colors, radius, selectionControl, space } from "../theme";
import {
  CAREGIVER_GENDER_PREFERENCE,
  HOME_PRESENCE,
  elderTasksForService,
  toggleElderTask,
  type ElderCareAnswers,
} from "@shared/booking/elderCareDetails";

function Chip({
  label,
  selected,
  role,
  onPress,
}: {
  label: string;
  selected: boolean;
  role: "checkbox" | "radio";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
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
  answers,
  onAnswers,
}: {
  serviceSlug: string | null | undefined;
  answers: ElderCareAnswers;
  onAnswers: (next: ElderCareAnswers) => void;
}) {
  const { t } = useTranslation();
  const tasks = elderTasksForService(serviceSlug);

  return (
    <View style={{ gap: space.lg }} nativeID="elder-care-details">
      <View
        testID="elder-care-emergency-note"
        style={{
          padding: space.sm,
          borderRadius: radius.md,
          backgroundColor: colors.surface2,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text size="sm" tone="muted">
          {t("elderCareBooking.emergencyDisclaimer")}
        </Text>
      </View>
      <View style={{ gap: space.sm }}>
        <Text weight="bold">{t("elderCareBooking.tasksTitle")}</Text>
        <View style={ui.wrap}>
          {tasks.map((task) => (
            <Chip
              key={task}
              role="checkbox"
              label={t(`elderCareBooking.tasks.${task}`)}
              selected={answers.tasks.includes(task)}
              onPress={() =>
                onAnswers({ ...answers, tasks: toggleElderTask(answers.tasks, task) })
              }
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
              label={t(`babysittingBooking.home.${presence}`)}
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
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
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