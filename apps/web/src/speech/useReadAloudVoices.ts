import { useEffect, useState } from "react";
import * as Option from "effect/Option";
import { getSpeechSynthesisModels } from "@t3tools/client-runtime/voice-input";
import {
  EMPTY_SPEECH_SYNTHESIS_CATALOG,
  type ReadAloudSettings,
  type SpeechSynthesisCatalog,
  type SpeechSynthesisProvider,
} from "@t3tools/contracts/readAloud";
import { usePreparedConnection } from "../state/session";
import { runEnvironmentSpeech } from "./runEnvironmentSpeech";

export interface ReadAloudVoiceChoice {
  readonly id: string;
  readonly name: string;
  readonly subtitle?: string;
}

const AVATAR_TONES = [
  "bg-blue-500/15 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300",
  "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300",
  "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300",
  "bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300",
  "bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-300",
  "bg-cyan-500/15 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-300",
  "bg-orange-500/15 text-orange-700 dark:bg-orange-400/20 dark:text-orange-300",
  "bg-indigo-500/15 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-300",
] as const;

/** Deterministic Speechify-style initials and tinted avatar tone for a voice. */
export function voiceAvatarPresentation(id: string, name: string) {
  const clean = name.replace(/\([^)]*\)/g, "").trim() || id.trim() || "Voice";
  const parts = clean.split(/[\s_-]+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  let hash = 0;
  const seed = id || clean;
  for (let index = 0; index < seed.length; index++) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  const tone = AVATAR_TONES[hash % AVATAR_TONES.length] ?? AVATAR_TONES[0];
  return { initials: initials || "VO", tone };
}

/** Loads available read-aloud voices for the active speech provider. */
export function useReadAloudVoices(settings: ReadAloudSettings, enabled: boolean) {
  const remote = settings.provider !== "off" && settings.provider !== "system";
  const prepared = Option.getOrNull(usePreparedConnection(settings.environmentId));
  const [systemVoices, setSystemVoices] = useState<ReadonlyArray<ReadAloudVoiceChoice>>([]);
  const catalogKey = JSON.stringify([settings.environmentId, settings.provider]);
  const [catalogState, setCatalogState] = useState<{
    readonly key: string;
    readonly catalog: SpeechSynthesisCatalog;
  }>({ key: "", catalog: EMPTY_SPEECH_SYNTHESIS_CATALOG });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The browser populates installed system voices asynchronously.
  useEffect(() => {
    if (!enabled || settings.provider !== "system" || !("speechSynthesis" in window)) return;
    const refresh = () => {
      setSystemVoices(
        speechSynthesis.getVoices().map((voice) => ({
          id: voice.voiceURI,
          name: voice.name,
          subtitle: voice.lang,
        })),
      );
    };
    refresh();
    speechSynthesis.addEventListener("voiceschanged", refresh);
    return () => speechSynthesis.removeEventListener("voiceschanged", refresh);
  }, [enabled, settings.provider]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches the selected environment's voice catalog when the voice picker opens.
  useEffect(() => {
    if (!enabled || !remote || !prepared) return;
    const abort = new AbortController();
    void runEnvironmentSpeech(
      getSpeechSynthesisModels(prepared, settings.provider as SpeechSynthesisProvider),
      { signal: abort.signal },
    ).then(
      (catalog) => {
        if (!abort.signal.aborted) {
          setCatalogState({ key: catalogKey, catalog });
        }
      },
      () => {
        if (!abort.signal.aborted) {
          setCatalogState({ key: catalogKey, catalog: EMPTY_SPEECH_SYNTHESIS_CATALOG });
        }
      },
    );
    return () => abort.abort();
  }, [enabled, remote, prepared, settings.provider, catalogKey]);

  const catalog =
    catalogState.key === catalogKey ? catalogState.catalog : EMPTY_SPEECH_SYNTHESIS_CATALOG;
  const model = settings.model || catalog.defaultModel;
  const modelEntry = catalog.models.find((entry) => entry.id === model);
  const voices: ReadonlyArray<ReadAloudVoiceChoice> =
    settings.provider === "system"
      ? systemVoices
      : (modelEntry?.voices ?? []).map((voice) => ({
          id: voice,
          name: modelEntry?.voiceNames?.[voice] ?? voice,
        }));
  const loading = enabled && remote && prepared !== null && catalogState.key !== catalogKey;
  const activeVoice = voices.find((entry) => entry.id === settings.voice) ?? null;

  return { voices, activeVoice, loading };
}
