import { useEffect, useState } from "react";
import {
  blank,
  combined,
  type MenuRequest,
  type Revision,
  type Snapshot,
} from "@t3tools/shared/skillMenu";
import type { ServerProviderSkill } from "@t3tools/contracts";

export async function requestMenu<T = Revision>(request: MenuRequest): Promise<T> {
  const bridge = window.desktopBridge?.skillMenu;
  if (!bridge) throw new Error("Desktop required");
  return JSON.parse(await bridge(JSON.stringify(request))) as T;
}

export function useSkillMenu(scope: string) {
  const [state, setData] = useState<Snapshot & { scope: string }>({
    scope,
    global: blank,
    project: blank,
  });
  const data = state.scope === scope ? state : { global: state.global, project: blank };
  const [failed, setFailed] = useState(false);
  const enabled = !!window.desktopBridge?.skillMenu && !!scope;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The CLI can publish a revision while this composer stays mounted.
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let reading = false;
    async function refresh() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const [global, project] = await Promise.all([
          requestMenu({ action: "read", scope: "global" }),
          requestMenu({ action: "read", scope }),
        ]);
        if (alive) {
          setData((old) =>
            old.scope === scope &&
            old.global.version >= global.version &&
            old.project.version >= project.version
              ? old
              : {
                  scope,
                  global: old.global.version > global.version ? old.global : global,
                  project:
                    old.scope === scope && old.project.version > project.version
                      ? old.project
                      : project,
                },
          );
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      } finally {
        reading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1200);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, scope]);
  const config = combined(data.global.config, data.project.config);
  const drafts: ServerProviderSkill[] = Object.entries(config.skills ?? {}).flatMap(
    ([name, rule]) =>
      name.startsWith("draft:") && rule.instructions?.trim()
        ? [
            {
              name,
              displayName: rule.label || name.slice(6),
              description: rule.description || rule.instructions.slice(0, 120),
              path: "local-draft:" + name,
              enabled: true,
            },
          ]
        : [],
  );
  return {
    data,
    enabled,
    failed,
    config,
    drafts,
    save: (key: "project" | "global", record: Revision) =>
      setData((old) =>
        old.scope === scope && record.version > old[key].version ? { ...old, [key]: record } : old,
      ),
  };
}
