import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { isHomeCategoryUnavailable } from "@shared/catalog/homeCategories";
import { useCategories } from "@/lib/queries";
import { Discovery } from "@/ui/Discovery";
import { serviceColorForCategory } from "@/ui/theme";
import { Button } from "@/ui/Button";
import { CustomerEmptyState } from "@/ui/CustomerEmptyState";

export default function Category() {
  // `mode=online` comes from a «بلغني» alert for an online request (issue 666).
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const { t } = useTranslation();
  const categories = useCategories();
  // An old link or notification to a switched-off service (school tutoring at launch).
  if (isHomeCategoryUnavailable(id, categories.data?.map((c) => c.slug))) {
    return (
      <View testID="category-unavailable" style={{ flex: 1, justifyContent: "center" }}>
        <CustomerEmptyState
          accentColor={serviceColorForCategory(id)}
          title={t("category.unavailableTitle")}
          body={t("category.unavailableBody")}
          action={
            <Button label={t("category.unavailableCta")} onPress={() => router.replace("/home")} />
          }
        />
      </View>
    );
  }
  return (
    <View testID="category-discovery" style={{ flex: 1 }}>
      <Discovery
        key={`${id}:${mode ?? ""}`}
        category={id}
        initialMode={mode === "online" ? "online" : undefined}
      />
    </View>
  );
}
