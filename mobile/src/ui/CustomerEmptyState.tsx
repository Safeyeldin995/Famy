import type { ReactNode } from "react";
import { CustomerEmpty } from "./customer/Primitives";
import { colors } from "./theme";

/** Matches the web EmptyState — geometric accent block, no illustration assets. */
export function CustomerEmptyState({
  accentColor = colors.surface2,
  title,
  body,
  action,
}: {
  accentColor?: string;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <CustomerEmpty accentColor={accentColor} title={title} body={body}>
      {action}
    </CustomerEmpty>
  );
}