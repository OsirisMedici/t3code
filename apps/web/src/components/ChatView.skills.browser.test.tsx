import { readComposerDraftPrompt } from "~/composerDraftStore";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  CODEX_PROVIDER,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));
import "~/index.css";

it("Skills Copilot adds only selected provider skills to an existing draft", async () => {
  const thread = threadWithHistory("skill-picker", 1);
  const skills = [
    ["design-experiments", "Compare five visual directions with the same content."],
    ["prototype", "Explore a working interaction before committing to a design."],
    ["hallmark", "Set an art direction with real materials."],
    ["visible-test", "Walk through the user journey."],
    ["code-review", "Review the implementation against its brief."],
    ["diagnosing-bugs", "Isolate a reproducible failure."],
    ["code-optimization-migration", "Measure and improve the slowest step."],
    ["research", "Check primary sources."],
  ].map(([name, description]) => ({
    name,
    description,
    enabled: true,
    path: "/skills/" + name + "/SKILL.md",
  }));
  using _env = installFakeEnvironment([thread], {
    providers: [{ ...CODEX_PROVIDER, skills }],
    acceptCommands: true,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/" + ENVIRONMENT_ID + "/" + thread.id] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot provides the router.
    router: false,
  });
  await page.viewport(1130, 760);
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard("Redesign my dashboard");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect.element(button("Compare designs")).toBeVisible();
  expect(document.documentElement.classList.contains("dark")).toBe(false);
  await button("Review selected skills").click();
  await expect.element(button("Add 3 to draft")).toBeVisible();
  await button("Prototype").last().click();
  await button("Add 2 to draft").click();
  expect(readComposerDraftPrompt(scopeThreadRef(ENVIRONMENT_ID, thread.id))).toBe(
    "$design-experiments $hallmark Redesign my dashboard",
  );
  await button("Skills").click();
  await page.getByPlaceholder("Find a skill or describe a task").fill("diagnos");
  await expect.element(button("Pin Diagnose")).toBeVisible();
  await button("Pin Diagnose").click();
  await button("Workflows").click();
  await expect.element(page.getByText("Make it faster", { exact: true })).toBeVisible();
  await page.getByText("Make it faster", { exact: true }).click();
  expect(readComposerDraftPrompt(scopeThreadRef(ENVIRONMENT_ID, thread.id))).toContain(
    "isolate the bottleneck",
  );
  await button("What am I missing?").click();
  await expect.element(page.getByText("Based on your draft", { exact: false })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(dispatchedCommands().some((c) => c.type === "message.dispatch")).toBe(false);
});
