import { describe, expect, it } from "vitest";
import { buildLaunch, resolvePrompt } from "../../src/main/action-runner";
import { DEFAULT_AUTOMATION, defaultActions } from "../../src/shared/defaults";
import type { AgentId, ProjectAction, ProjectConfig } from "../../src/shared/types";

function project(agent: AgentId, overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    id: "p1",
    name: "Demo",
    agent,
    cwd: "/tmp/demo",
    resumeTarget: "",
    actions: defaultActions(agent),
    automation: { ...DEFAULT_AUTOMATION },
    lastPrompt: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides
  };
}

function actionOf(agent: AgentId, id: string): ProjectAction {
  const action = defaultActions(agent).find((item) => item.id === id);
  if (!action) throw new Error(`Missing default action ${id}`);
  return action;
}

describe("default action set", () => {
  for (const agent of ["codex", "claude", "antigravity"] as const) {
    it(`ships continue, resend, goal and loop for ${agent}`, () => {
      expect(defaultActions(agent).map((action) => action.id)).toEqual([
        "continue",
        "resend",
        "goal",
        "loop"
      ]);
    });

    it(`gives every ${agent} action both labels and a prompt`, () => {
      for (const action of defaultActions(agent)) {
        expect(action.label.en.trim()).not.toBe("");
        expect(action.label["zh-TW"].trim()).not.toBe("");
        expect(action.prompt.trim()).not.toBe("");
      }
    });
  }

  it("only uses the /loop slash command for Claude Code", () => {
    expect(actionOf("claude", "loop").prompt).toBe("/loop");
    expect(actionOf("codex", "loop").prompt).not.toMatch(/^\//);
    expect(actionOf("antigravity", "loop").prompt).not.toMatch(/^\//);
  });

  it("asks for confirmation before an unattended loop", () => {
    expect(actionOf("codex", "loop").confirmBeforeRun).toBe(true);
    expect(actionOf("codex", "continue").confirmBeforeRun).toBe(false);
  });
});

describe("prompt resolution", () => {
  it("sends the stored prompt for a resend action", () => {
    const resend = actionOf("codex", "resend");
    expect(resolvePrompt(project("codex", { lastPrompt: "Fix the failing test" }), resend)).toBe(
      "Fix the failing test"
    );
  });

  it("falls back to the action prompt when nothing has run yet", () => {
    const resend = actionOf("codex", "resend");
    expect(resolvePrompt(project("codex"), resend)).toBe(resend.prompt);
  });

  it("ignores the stored prompt for a normal action", () => {
    const goal = actionOf("codex", "goal");
    expect(resolvePrompt(project("codex", { lastPrompt: "stale" }), goal)).toBe(goal.prompt);
  });

  it("supports a fully custom action", () => {
    const custom: ProjectAction = {
      id: "custom-1",
      label: { en: "Ship it", "zh-TW": "出貨" },
      prompt: "/release --dry-run",
      mode: "prompt",
      confirmBeforeRun: true
    };
    expect(resolvePrompt(project("claude"), custom)).toBe("/release --dry-run");
  });
});

describe("agent launch arguments", () => {
  it("resumes the most recent Codex session when no target is set", () => {
    const launch = buildLaunch(project("codex"), "continue");
    expect(launch.args).toEqual(["exec", "resume", "--json", "--last", "-"]);
    expect(launch.stdinPrompt).toBe(true);
  });

  it("resumes a named Codex session", () => {
    const launch = buildLaunch(project("codex", { resumeTarget: "abc-123" }), "continue");
    expect(launch.args).toEqual(["exec", "resume", "--json", "abc-123", "-"]);
  });

  it("continues the latest Claude session and never puts the prompt on the command line", () => {
    const launch = buildLaunch(project("claude"), "/loop");
    expect(launch.args).toEqual(["-p", "--continue", "--output-format", "stream-json", "--verbose"]);
    expect(launch.args).not.toContain("/loop");
    expect(launch.stdinPrompt).toBe(true);
  });

  it("resumes a named Claude session", () => {
    const launch = buildLaunch(project("claude", { resumeTarget: "session_42" }), "/loop");
    expect(launch.args.slice(0, 3)).toEqual(["-p", "--resume", "session_42"]);
  });

  it("passes the Antigravity prompt as a single argument", () => {
    const launch = buildLaunch(project("antigravity"), "keep going");
    expect(launch.args).toEqual(["-p", "-c", "--output-format", "stream-json", "keep going"]);
    expect(launch.stdinPrompt).toBe(false);
  });
});
