import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { Text } from "../Text";
import { Field, ui } from "../Page";
import { colors, radius, selectionControl, space } from "../theme";
import { CustomerQuestionBlock } from "./Primitives";
import {
  BABYSITTING_PETS,
  BABYSITTING_TASKS,
  HOME_PRESENCE,
  childForSitter,
  sitterMaxChildren,
  togglePet,
  toggleTask,
  type BabysittingAnswers,
  type BabysittingTerms,
} from "@shared/booking/babysittingDetails";

type Member = { id: string; full_name: string | null; date_of_birth?: string | null };

function Chip({
  label,
  selected,
  disabled,
  role,
  onPress,
  hint,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  role: "checkbox" | "radio";
  onPress: () => void;
  hint?: string;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={hint ? `${label}، ${hint}` : label}
      accessibilityState={{ checked: selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        ui.choice,
        {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: space.xs,
          opacity: disabled ? 0.5 : 1,
        },
        selected && selectionControl.selected,
        !selected && { backgroundColor: colors.surface2 },
        pressed && ui.pressed,
      ]}
    >
      {selected ? <Check size={16} color={colors.brand} /> : null}
      <View style={{ flexShrink: 1 }}>
        <Text weight="bold" tone={selected ? "brand" : "default"}>
          {label}
        </Text>
        {hint ? (
          <Text size="sm" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * Babysitting: pick one or more children the sitter takes, then four short
 * questions (what to do, who's home, pets, special needs). Big chips, few words.
 */
export function BabysittingBookingDetails({
  members,
  memberLabel,
  childIds,
  onChildIds,
  answers,
  onAnswers,
  terms,
  startAt,
}: {
  members: Member[];
  memberLabel: (m: Member) => string;
  childIds: string[];
  onChildIds: (ids: string[]) => void;
  answers: BabysittingAnswers;
  onAnswers: (next: BabysittingAnswers) => void;
  terms: BabysittingTerms | null | undefined;
  startAt: Date | null;
}) {
  const { t } = useTranslation();
  const max = sitterMaxChildren(terms);
  const full = childIds.length >= max;

  return (
    <View style={{ gap: space.lg }} nativeID="babysitting-details">
      <CustomerQuestionBlock title={t("babysittingBooking.childrenTitle")}>
        <Text size="caption" tone="muted">
          {t("babysittingBooking.childrenHint", { count: max })}
        </Text>
        <View style={ui.wrap}>
          {members.map((m) => {
            const fit = childForSitter(m, startAt, terms);
            const selected = childIds.includes(m.id);
            const blockedReason = !fit.ok
              ? t(`babysittingBooking.childBlocked.${fit.reason}`)
              : !selected && full
                ? t("babysittingBooking.childBlocked.full", { count: max })
                : undefined;
            return (
              <Chip
                key={m.id}
                role="checkbox"
                label={memberLabel(m)}
                selected={selected}
                disabled={!selected && (!fit.ok || full)}
                hint={!selected ? blockedReason : undefined}
                onPress={() =>
                  onChildIds(selected ? childIds.filter((id) => id !== m.id) : [...childIds, m.id])
                }
              />
            );
          })}
        </View>
      </CustomerQuestionBlock>

      {childIds.length > 0 ? (
        <>
          <CustomerQuestionBlock title={t("babysittingBooking.tasksTitle")}>
            <View style={ui.wrap}>
              {BABYSITTING_TASKS.map((task) => (
                <Chip
                  key={task}
                  role="checkbox"
                  label={t(`babysittingBooking.tasks.${task}`)}
                  selected={answers.tasks.includes(task)}
                  onPress={() => onAnswers({ ...answers, tasks: toggleTask(answers.tasks, task) })}
                />
              ))}
            </View>
          </CustomerQuestionBlock>

          <CustomerQuestionBlock title={t("babysittingBooking.homeTitle")}>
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
            {answers.homePresence === "alone" ? (
              <Text size="sm" tone="muted">
                {t("babysittingBooking.homeAloneHint")}
              </Text>
            ) : null}
          </CustomerQuestionBlock>

          <CustomerQuestionBlock title={t("babysittingBooking.petsTitle")}>
            <View style={ui.wrap}>
              {BABYSITTING_PETS.map((pet) => (
                <Chip
                  key={pet}
                  role="checkbox"
                  label={t(`babysittingBooking.pets.${pet}`)}
                  selected={answers.pets.includes(pet)}
                  onPress={() => onAnswers({ ...answers, pets: togglePet(answers.pets, pet) })}
                />
              ))}
            </View>
          </CustomerQuestionBlock>

          <CustomerQuestionBlock title={t("babysittingBooking.specialTitle")}>
            {terms?.special_needs_experience ? (
              <Text size="sm" tone="success" weight="bold">
                {t("babysittingBooking.specialExperienceBadge")}
              </Text>
            ) : null}
            {members
              .filter((m) => childIds.includes(m.id))
              .map((m) => {
                const on = Object.prototype.hasOwnProperty.call(answers.specialNeeds, m.id);
                return (
                  <View
                    key={m.id}
                    style={{
                      gap: space.sm,
                      padding: space.sm,
                      borderRadius: radius.lg,
                      backgroundColor: colors.surface2,
                    }}
                  >
                    <Chip
                      role="checkbox"
                      label={t("babysittingBooking.specialFor", { name: m.full_name ?? "" })}
                      selected={on}
                      onPress={() => {
                        const next = { ...answers.specialNeeds };
                        if (on) delete next[m.id];
                        else next[m.id] = "";
                        onAnswers({ ...answers, specialNeeds: next });
                      }}
                    />
                    {on ? (
                      <Field
                        label={t("babysittingBooking.specialNote")}
                        value={answers.specialNeeds[m.id] ?? ""}
                        maxLength={300}
                        multiline
                        onChangeText={(note) =>
                          onAnswers({
                            ...answers,
                            specialNeeds: { ...answers.specialNeeds, [m.id]: note },
                          })
                        }
                      />
                    ) : null}
                  </View>
                );
              })}
          </CustomerQuestionBlock>
        </>
      ) : null}
    </View>
  );
}
