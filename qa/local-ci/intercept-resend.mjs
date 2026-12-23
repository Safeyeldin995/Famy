/**
 * Preloaded (`node --import`) into the local production build by the email worker
 * spec: a request to Resend never leaves the machine. It is appended to
 * RESEND_CAPTURE_FILE, one JSON object per line, and answered like Resend does.
 */
import fs from "node:fs";

const file = process.env.RESEND_CAPTURE_FILE;
if (!file) throw new Error("[intercept-resend] RESEND_CAPTURE_FILE is required.");

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "api.resend.com") return realFetch(input, init);
  const headers = new Headers(init?.headers);
  fs.appendFileSync(
    file,
    `${JSON.stringify({ ...JSON.parse(String(init?.body)), idempotencyKey: headers.get("idempotency-key") })}\n`,
  );
  return Response.json({ id: `intercepted-${Date.now()}` });
};
