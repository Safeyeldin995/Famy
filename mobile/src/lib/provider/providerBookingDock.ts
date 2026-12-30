import type { ReactNode } from "react";
import { providerCustomerNoShowOption } from "@/lib/customerCasesPure";

export type ProviderBookingDockInput = {
  status: string;
  isOnline: boolean;
  isLesson: boolean;
  serviceMode: string | null | undefined;
  startAt: string | null | undefined;
  nowMs: number;
  noShowReports?: { status: string }[];
  casesLoaded: boolean;
};

/** Whether the provider booking screen should render a footer strip at all. */
export function providerBookingDockHasContent(input: ProviderBookingDockInput): boolean {
  const { status, isOnline, serviceMode, startAt, nowMs, noShowReports, casesLoaded } = input;

  if (status === "pending") return true;
  if (status === "confirmed") return true;
  if (status === "in_progress" || status === "completion_requested") return true;
  if (["completed", "cancelled", "no_show", "disputed"].includes(status)) return true;

  if (status === "on_the_way" && !isOnline) return true;
  if (status === "arrived" && !isOnline) return true;
  if (status === "arrival_confirmed" && !isOnline) return true;

  if (!isOnline && ["on_the_way", "arrived", "no_show"].includes(status)) {
    const { canReport, reportOpen } = providerCustomerNoShowOption({
      bookingStatus: status,
      serviceMode,
      startAt,
      now: new Date(nowMs),
      noShowReports,
    });
    if (reportOpen) return true;
    if (canReport && casesLoaded) return true;
  }

  return false;
}

/** React footers must be undefined, not an empty fragment, so Page does not reserve space. */
export function providerBookingFooterOrUndefined(content: ReactNode): ReactNode | undefined {
  if (content == null || content === false) return undefined;
  if (Array.isArray(content) && content.every((child) => child == null || child === false)) {
    return undefined;
  }
  return content;
}