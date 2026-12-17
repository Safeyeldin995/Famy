import { createPaymobCheckoutFn } from "@/lib/paymob.functions";
import { paymentBlockMessage } from "@/lib/booking/paymentBlockMessage";

export type PaymobCheckoutRedirectOptions = {
  returnSurface?: "app" | "online_web";
};

export async function redirectToPaymobCheckout(
  bookingId: string,
  paymentId?: string,
  options?: PaymobCheckoutRedirectOptions,
): Promise<{ ok: true; checkoutUrl: string } | { ok: false; message: string }> {
  if (typeof window === "undefined") {
    return { ok: false, message: "Paymob checkout is only available in the browser." };
  }
  try {
    const result = await createPaymobCheckoutFn({
      data: {
        bookingId,
        paymentId,
        returnSurface: options?.returnSurface ?? "app",
      },
    });
    window.location.assign(result.checkoutUrl);
    return { ok: true, checkoutUrl: result.checkoutUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start Paymob checkout.";
    console.error("[paymob.checkout]", message);
    // Server refusals (teacher has not accepted yet, booking closed) get customer copy.
    return { ok: false, message: paymentBlockMessage(error) ?? message };
  }
}
