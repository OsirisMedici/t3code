import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts/readAloud";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  __resetClientSettingsPersistenceForTests,
  updateClientSettings,
} from "../../hooks/useSettings";
import { readAloudController } from "../../speech/readAloud";
import { TooltipProvider } from "../ui/tooltip";
import {
  hasReadAloudRightRailClearance,
  READ_ALOUD_RAIL_MIN_GUTTER_PX,
  ReadAloudBar,
  resolvePlayingThreadRef,
} from "./ReadAloudBar";
import { ReadAloudButton } from "./ReadAloudButton";

async function setupSystemReadAloudTest() {
  const speakSpy = vi.spyOn(window.speechSynthesis, "speak").mockImplementation(() => {});
  const pauseSpy = vi.spyOn(window.speechSynthesis, "pause").mockImplementation(() => {});
  const resumeSpy = vi.spyOn(window.speechSynthesis, "resume").mockImplementation(() => {});
  const cancelSpy = vi.spyOn(window.speechSynthesis, "cancel").mockImplementation(() => {});
  const voicesSpy = vi.spyOn(window.speechSynthesis, "getVoices").mockReturnValue([]);

  await updateClientSettings({
    readAloud: {
      ...DEFAULT_READ_ALOUD_SETTINGS,
      provider: "system",
      speed: 1.5,
      voice: "",
    },
  });

  onTestFinished(() => {
    readAloudController.stop();
    __resetClientSettingsPersistenceForTests();
    speakSpy.mockRestore();
    pauseSpy.mockRestore();
    resumeSpy.mockRestore();
    cancelSpy.mockRestore();
    voicesSpy.mockRestore();
  });
}

describe("ReadAloudBar and opening ReadAloudButton (SCA-187, SCA-188, SCA-189)", () => {
  it("docks cleanly above chat text when right gutter clearance is tight and floats only when clear", async () => {
    expect(hasReadAloudRightRailClearance(READ_ALOUD_RAIL_MIN_GUTTER_PX - 1)).toBe(false);
    expect(hasReadAloudRightRailClearance(READ_ALOUD_RAIL_MIN_GUTTER_PX)).toBe(true);

    await setupSystemReadAloudTest();
    const sourceA = {
      environmentId: "env-1",
      threadId: "thread-a",
      routeThreadKey: "env-1:thread-a",
      threadTitle: "Design Review",
      messageId: "msg-1",
    };
    void readAloudController.start(
      "env-1:thread-a:msg-1",
      "Hello from a narrow split view.",
      { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "system" },
      undefined,
      false,
      undefined,
      sourceA,
    );
    await vi.waitFor(() => expect(readAloudController.getSnapshot().status).toBe("playing"));

    await using screen = await render(
      <TooltipProvider>
        <div className="relative flex h-[420px] w-[520px] flex-col border border-border bg-background">
          <ReadAloudBar
            routeThreadKey="env-1:thread-a"
            hasRightRailGutter={false}
            latestReadable={{
              id: "env-1:thread-a:msg-1",
              text: "Hello from a narrow split view.",
              source: sourceA,
            }}
          />
          <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
            <p data-testid="chat-prose" className="text-sm leading-6">
              This assistant reply stretches across the full narrow split-pane width so any floating
              right-edge rail would otherwise occlude characters on the right side.
            </p>
          </div>
        </div>
      </TooltipProvider>,
      { router: false },
    );

    const dockedBar = screen.container.querySelector<HTMLElement>(
      '[data-testid="read-aloud-docked-bar"]',
    );
    const floatingRail = screen.container.querySelector<HTMLElement>(
      '[data-testid="read-aloud-floating-rail"]',
    );
    const prose = screen.container.querySelector<HTMLElement>('[data-testid="chat-prose"]');
    expect(dockedBar).not.toBeNull();
    expect(floatingRail).toBeNull();
    expect(prose).not.toBeNull();

    // Docked bar sits completely above the chat prose with zero vertical or horizontal overlap.
    const barRect = dockedBar!.getBoundingClientRect();
    const proseRect = prose!.getBoundingClientRect();
    expect(barRect.bottom).toBeLessThanOrEqual(proseRect.top);

    // Wide gutter switches to the floating right-edge rail.
    await screen.rerender(
      <TooltipProvider>
        <div className="relative flex h-[420px] w-[1080px] flex-col border border-border bg-background">
          <ReadAloudBar
            routeThreadKey="env-1:thread-a"
            hasRightRailGutter
            latestReadable={{
              id: "env-1:thread-a:msg-1",
              text: "Hello from a narrow split view.",
              source: sourceA,
            }}
          />
          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-24 py-2">
            <p data-testid="chat-prose" className="mx-auto max-w-2xl text-sm leading-6">
              Wide desktop view leaves clear right margin for the floating Speechify rail.
            </p>
          </div>
        </div>
      </TooltipProvider>,
    );

    const wideRail = screen.container.querySelector<HTMLElement>(
      '[data-testid="read-aloud-floating-rail"]',
    );
    const wideProse = screen.container.querySelector<HTMLElement>('[data-testid="chat-prose"]');
    expect(wideRail).not.toBeNull();
    expect(screen.container.querySelector('[data-testid="read-aloud-docked-bar"]')).toBeNull();
    expect(wideProse!.getBoundingClientRect().right).toBeLessThan(
      wideRail!.getBoundingClientRect().left,
    );
  });

  it("keeps playing across chat switches, names the playing chat, and jumps back in one click", async () => {
    await setupSystemReadAloudTest();
    expect(resolvePlayingThreadRef({ routeThreadKey: "ocean:mcp:launch:alpha" })).toEqual({
      environmentId: "ocean",
      threadId: "mcp:launch:alpha",
    });
    const onJumpToThread = vi.fn();
    const sourceA = {
      environmentId: "env-1",
      threadId: "thread-alpha",
      routeThreadKey: "env-1:thread-alpha",
      threadTitle: "Release Checklist",
      messageId: "msg-alpha",
    };

    void readAloudController.start(
      "env-1:thread-alpha:msg-alpha",
      "Reading from the release checklist thread.",
      { ...DEFAULT_READ_ALOUD_SETTINGS, provider: "system" },
      undefined,
      false,
      undefined,
      sourceA,
    );
    await vi.waitFor(() => expect(readAloudController.getSnapshot().status).toBe("playing"));

    await using screen = await render(
      <TooltipProvider>
        <ReadAloudBar
          routeThreadKey="env-1:thread-beta"
          hasRightRailGutter
          latestReadable={{
            id: "env-1:thread-beta:msg-beta",
            text: "Another thread message.",
          }}
          onJumpToThread={onJumpToThread}
        />
      </TooltipProvider>,
      { router: false },
    );

    // Playback continues and shows the playing chat title with a one-click jump back button.
    expect(readAloudController.getSnapshot().status).toBe("playing");
    const jumpButton = screen.getByTestId("read-aloud-jump-thread");
    await expect.element(jumpButton).toBeVisible();
    await expect.element(jumpButton).toHaveTextContent("Release Checklist");

    await userEvent.click(jumpButton);
    expect(onJumpToThread).toHaveBeenCalledWith({
      environmentId: "env-1",
      threadId: "thread-alpha",
    });

    // Stopping collapses cleanly.
    await userEvent.click(screen.getByRole("button", { name: "Stop reading" }));
    expect(readAloudController.getSnapshot().status).toBe("idle");
  });

  it("renders an accessible opening Read Aloud trigger with play, pause/resume, and stop states", async () => {
    await setupSystemReadAloudTest();
    const source = {
      environmentId: "env-1",
      threadId: "thread-top",
      routeThreadKey: "env-1:thread-top",
      threadTitle: "Top Trigger Test",
      messageId: "msg-top",
    };

    await using screen = await render(
      <TooltipProvider>
        <div>
          <ReadAloudButton
            id="env-1:thread-top:msg-top"
            text="Start reading right from the opening of the reply."
            source={source}
            placement="opening"
          />
          <p>Start reading right from the opening of the reply.</p>
        </div>
      </TooltipProvider>,
      { router: false },
    );

    const openingButton = screen.getByTestId("read-aloud-opening-button");
    await expect.element(openingButton).toBeVisible();
    await expect.element(openingButton).toHaveAccessibleName("Read aloud");

    await userEvent.click(openingButton);
    await vi.waitFor(() => expect(readAloudController.getSnapshot().status).toBe("playing"));
    await expect.element(openingButton).toHaveAccessibleName("Stop reading");
    expect(readAloudController.getSnapshot().source).toEqual(source);

    readAloudController.pause();
    await expect.element(openingButton).toHaveAccessibleName("Resume reading");

    await userEvent.click(openingButton);
    await vi.waitFor(() => expect(readAloudController.getSnapshot().status).toBe("playing"));

    await userEvent.click(openingButton);
    expect(readAloudController.getSnapshot().status).toBe("idle");
    await expect.element(openingButton).toHaveAccessibleName("Read aloud");
  });
});
