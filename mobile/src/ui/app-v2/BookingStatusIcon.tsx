import { Check, Clock, X } from "lucide-react-native";
import { View } from "react-native";
import { statusChipStyle } from "@/ui/customer/statusChipStyle";
import { radius } from "@/ui/theme";

export function BookingStatusIcon({ status }: { status: string }) {
  const tone = statusChipStyle(status);
  const cancelled = status === "cancelled" || status === "no_show";
  const pending = status === "pending" || status === "completion_requested";
  return (
    <View
      style={{
        width: 56,
        height: 56,
        borderRadius: radius.pill,
        backgroundColor: tone.backgroundColor,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {cancelled ? (
        <X size={28} color={tone.color} />
      ) : pending ? (
        <Clock size={28} color={tone.color} />
      ) : (
        <Check size={28} color={tone.color} />
      )}
    </View>
  );
}
