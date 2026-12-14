import { VoiceInputController } from "@t3tools/client-runtime/voice-input";
import { expect, it, vi } from "vite-plus/test";
import { stubGlobal } from "../../test/render";
import { createBrowserPcmCapture } from "./browserPcmCapture";
import { requestMicrophone } from "./requestMicrophone";

it("records from the chosen microphone, cancels an unanswered prompt, and stops a late stream", async () => {
  let grantPermission!: (media: MediaStream) => void;
  const permission = new Promise<MediaStream>((resolve) => {
    grantPermission = resolve;
  });
  using microphone = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockReturnValue(permission);
  const capture = createBrowserPcmCapture(
    {
      getMicrophoneId: async () => "blue-yeti",
      onLevel: vi.fn(),
      onError: vi.fn(),
    },
    async () => ({ locale: "en", transcribe: async () => "" }),
  );
  const abort = new AbortController();
  await capture.transcriber.prepare({ signal: abort.signal });
  const rejected = vi.fn();
  const preparing = capture.recorder.prepareToRecordAsync(abort.signal).catch(rejected);
  await vi.waitFor(() =>
    expect(microphone).toHaveBeenCalledExactlyOnceWith({
      audio: { deviceId: { exact: "blue-yeti" } },
    }),
  );
  abort.abort();
  const stop = vi.fn();
  try {
    await vi.waitFor(() => expect(rejected).toHaveBeenCalledWith(abort.signal.reason));
  } finally {
    grantPermission({ getTracks: () => [{ stop }] } as unknown as MediaStream);
    await preparing;
  }
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
});

it("falls back to the system default when the saved microphone is gone, and reports other failures", async () => {
  const media = {} as MediaStream;
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValueOnce(new DOMException("gone", "OverconstrainedError"))
    .mockResolvedValueOnce(media);
  await expect(requestMicrophone("blue-yeti")).resolves.toBe(media);
  expect(microphone).toHaveBeenLastCalledWith({ audio: true });

  const denied = new DOMException("denied", "NotAllowedError");
  microphone.mockRejectedValueOnce(denied);
  await expect(requestMicrophone("blue-yeti")).rejects.toBe(denied);
  expect(microphone).toHaveBeenCalledTimes(3);
});

it("unblocks and releases the voice session when aborted during a hung AudioContext.resume, and resumes suspended capture", async () => {
  let resumeCount = 0;
  let closeCount = 0;
  let stateChangeListener: (() => void) | undefined;
  let contextState: AudioContextState = "running";
  let resumeCalls = 0;
  using _audioContext = stubGlobal(
    "AudioContext",
    class {
      get state() {
        return contextState;
      }
      audioWorklet = { addModule: async () => {} };
      createMediaStreamSource() {
        return { connect() {} };
      }
      addEventListener(type: string, listener: () => void) {
        if (type === "statechange") stateChangeListener = listener;
      }
      removeEventListener(type: string, listener: () => void) {
        if (type === "statechange" && stateChangeListener === listener) {
          stateChangeListener = undefined;
        }
      }
      resume() {
        resumeCalls += 1;
        resumeCount += 1;
        // First resume hangs forever (simulates macOS CoreAudio/Bluetooth stall).
        if (resumeCount === 1) return new Promise<void>(() => {});
        contextState = "running";
        return Promise.resolve();
      }
      close() {
        closeCount += 1;
        return Promise.resolve();
      }
    },
  );
  using _worklet = stubGlobal(
    "AudioWorkletNode",
    class {
      port = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage(message: string) {
          if (message === "stop") this.onmessage?.({ data: "stopped" });
        },
        close() {},
      };
      connect() {}
      disconnect() {}
    },
  );
  const stopTrack = vi.fn();
  using _mic = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue({
    getTracks: () => [{ stop: stopTrack, addEventListener() {} }],
  } as unknown as MediaStream);

  const capture = createBrowserPcmCapture(
    {
      getMicrophoneId: async () => "",
      onLevel: vi.fn(),
      onError: vi.fn(),
    },
    async () => ({ locale: "en", transcribe: async () => "ok" }),
  );
  const controller = new VoiceInputController({
    recorder: capture.recorder,
    getTranscriber: () => capture.transcriber,
    requestPermission: async () => ({ granted: true, canAskAgain: true }),
    configureRecording: async () => {},
    releaseRecording: async () => capture.cancelRecording(),
    deleteRecording: capture.deleteRecording,
    readDraft: () => ({ ownerKey: "draft", text: "", selection: { start: 0, end: 0 } }),
    commitDraft: vi.fn(),
    onStateChange() {},
  });
  using _controller = { [Symbol.dispose]: () => controller.dispose() };

  const firstStart = controller.start();
  await vi.waitFor(() => expect(resumeCalls).toBe(1));
  controller.cancel();
  await firstStart;
  expect(closeCount).toBeGreaterThanOrEqual(1);
  expect(stopTrack).toHaveBeenCalled();

  // Subsequent start must not deadlock waiting on the cancelled session.
  await controller.start();
  expect(controller.currentState.phase).toBe("recording");

  // AudioContext suspending mid-recording should automatically trigger resume().
  const resumesBeforeSuspend = resumeCalls;
  contextState = "suspended";
  stateChangeListener?.();
  expect(resumeCalls).toBe(resumesBeforeSuspend + 1);

  controller.cancel();
});
