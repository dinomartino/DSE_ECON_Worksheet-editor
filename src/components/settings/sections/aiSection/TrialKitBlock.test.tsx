import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SettingsSectionProps } from "@/settings/sections";
import AiSection from "./AiSection";
import { TrialKitBlock, TrialKitBlockView } from "./TrialKitBlock";

// Both are `lazy()`: a server render starts loading them (the chat stores, the whole studio: 300+
// modules) and never draws them, so this file ended with them still loading into the next one (k-1008).
vi.mock("@/components/studio/TrialView", () => ({ TrialView: () => null }));
vi.mock("./ChatHistoryBlock", () => ({ default: () => null }));

const render = () => {
  const props: SettingsSectionProps = {
    env: { desktop: false },
    setCloseGuard: () => {},
  };
  return renderToStaticMarkup(createElement(AiSection, props));
};
const view = (open: boolean, onTurnOff?: () => void) =>
  renderToStaticMarkup(
    createElement(TrialKitBlockView, {
      open,
      onOpen: () => {},
      onClose: () => {},
      onTurnOff,
    }),
  );

describe("Settings → AI: the Question studio trial", () => {
  it("is present while the studio trial is on, with the button and no kit yet", () => {
    const html = render();
    expect(html).toContain("data-studio-trial-block");
    expect(html).toContain("Question studio trial");
    expect(html).toContain("Open the trial kit");
    expect(html).not.toContain("data-studio-trial>");
  });

  it("is absent when the studio trial is off", () => {
    expect(renderToStaticMarkup(createElement(TrialKitBlock, { on: false }))).toBe("");
    expect(renderToStaticMarkup(createElement(TrialKitBlock, { on: true }))).toContain("data-studio-trial-block");
  });

  // Added with the flip (k-0859, u-87hs "hide the trial kit block from teachers"): the studio is on in a
  // release build, so the switch reads on, and the kit (a maker's tool) must still not be drawn.
  it("is not drawn in a release build, nor the Development tools row that holds it, though the section is", async () => {
    vi.stubEnv("NEXT_PUBLIC_RELEASE_BUILD", "1");
    vi.resetModules();
    try {
      const release = await import("./AiSection");
      const html = renderToStaticMarkup(createElement(release.default, { env: { desktop: false }, setCloseGuard: () => {} }));
      expect(html).toContain("Sign in with DSEcon Mentor");
      expect(html).not.toContain("data-studio-trial-block");
      expect(html).not.toContain("Development tools");
      const block = await import("./TrialKitBlock");
      expect(renderToStaticMarkup(createElement(block.TrialKitBlock, { on: true }))).toBe("");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("opens the trial kit in a dialog", () => {
    const html = view(true);
    expect(html).toContain('role="dialog"');
    expect(html).toContain("data-studio-trial");
  });

  it("offers Turn the trial off only when given (a release build)", () => {
    expect(view(false)).not.toContain("data-studio-trial-off");
    expect(view(false, () => {})).toContain("Turn the trial off");
  });
});
