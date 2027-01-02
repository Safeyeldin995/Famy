/** i18n key under bookFlow.promoError.* for a validation reason from the server. */
export function checkoutPromoErrorKey(reason: string | undefined): `bookFlow.promoError.${string}` {
  const safe = reason && /^[a-z_]+$/.test(reason) ? reason : "not_found";
  return `bookFlow.promoError.${safe}`;
}
