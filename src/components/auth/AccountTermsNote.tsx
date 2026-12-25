import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** Shown wherever an account can be created: the person confirms the age and the terms. */
export function AccountTermsNote() {
  const { t } = useTranslation();
  return (
    <p className="text-pro-12 leading-6 text-muted-foreground">
      {t("auth.terms")}{" "}
      <Link to="/terms" className="font-bold text-foreground underline underline-offset-4">
        {t("auth.termsLink")}
      </Link>{" "}
      {t("auth.and")}{" "}
      <Link to="/privacy" className="font-bold text-foreground underline underline-offset-4">
        {t("auth.privacyLink")}
      </Link>
    </p>
  );
}
