import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AvatarArt } from "@/components/avatar/AvatarArt";
import { captureSentryException, initSentryClient } from "../client";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The real SDK, with only the network replaced: what leaves the browser after a click on an avatar. */
it("sends no name from the page, in an error report or in a click-speed measurement", async () => {
  const sent: string[] = [];
  const decoder = new TextDecoder();
  vi.stubGlobal("fetch", async (_url: unknown, init?: { body?: string | Uint8Array }) => {
    const body = init?.body ?? "";
    sent.push(typeof body === "string" ? body : decoder.decode(body));
    return new Response("{}");
  });
  vi.stubGlobal("requestIdleCallback", (run: () => void) => run());
  vi.stubEnv("VITE_SENTRY_DSN", "https://key@sentry.invalid/1");

  initSentryClient();
  const Sentry = await import("@sentry/react");
  await vi.waitFor(() => expect(Sentry.getClient()).toBeDefined());

  const { container } = render(<AvatarArt kind="female" title="مريم أحمد" />);
  fireEvent.click(container.querySelector("path")!);
  captureSentryException(new Error("boom"));
  // How the SDK reports a click-speed measurement (INP): alone, outside a transaction.
  Sentry.startInactiveSpan({
    name: 'svg[aria-label="مريم أحمد"] > path',
    attributes: { "sentry.op": "ui.interaction.click" },
    experimental: { standalone: true },
  })?.end();

  await vi.waitFor(() => expect(sent.join("\n")).toContain("ui.interaction.click"));
  await vi.waitFor(() => expect(sent.join("\n")).toContain("boom"));
  const reports = sent.join("\n");
  expect(reports).toContain("ui.click");
  expect(reports).toContain("svg[aria-label] > path");
  expect(reports).not.toMatch(/مريم|أحمد/);
});
