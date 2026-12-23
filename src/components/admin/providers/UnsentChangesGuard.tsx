import { useBlocker } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";

/**
 * Asks before the admin leaves an application with rejected items and no
 * change request sent: the provider is notified about rejected items only with
 * «اطلب تعديل». In-app links ask in the admin confirm; closing or reloading the
 * tab uses the browser's own prompt (beforeunload).
 */
export function UnsentChangesGuard({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const blocker = useBlocker({
    // A hash link on the same page (#admin-provider-documents) is not leaving it.
    shouldBlockFn: ({ current, next }) => active && current.pathname !== next.pathname,
    enableBeforeUnload: () => active,
    withResolver: true,
  });
  return (
    <AdminConfirmModal
      open={blocker.status === "blocked"}
      title={t("adminReview.leaveTitle")}
      body={t("adminReview.leaveBody")}
      cancelLabel={t("adminReview.stayOnPage")}
      confirmLabel={t("adminReview.leaveConfirm")}
      destructive
      onCancel={() => blocker.reset?.()}
      onConfirm={() => blocker.proceed?.()}
    />
  );
}
