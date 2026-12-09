import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const platform = vi.hoisted(() => ({ native: true }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => platform.native },
}));
import { EvolixCredit } from "../shared/EvolixCredit";
it("Android ownership credit uses a navigation handled by Capacitor's external-intent bridge", () => {
  platform.native = true;
  const html = renderToStaticMarkup(createElement(EvolixCredit));
  expect(html).toContain('href="https://evolix-studio.in/"');
  expect(html).toContain('target="_self"');
  expect(html).toContain("Owned by Evolix Studio");
  expect(html).not.toContain("Powered by");
});
it("the browser ownership credit keeps a protected new-tab link", () => {
  platform.native = false;
  const html = renderToStaticMarkup(createElement(EvolixCredit));
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noopener noreferrer"');
});
