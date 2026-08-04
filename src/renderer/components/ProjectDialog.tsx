import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  Option,
  Switch,
  Textarea
} from "@fluentui/react-components";
import {
  Add20Regular,
  Delete20Regular,
  Dismiss20Regular,
  Folder20Regular
} from "@fluentui/react-icons";
import { DEFAULT_AUTOMATION, defaultActions } from "../../shared/defaults";
import type {
  AgentId,
  Locale,
  ProjectAction,
  ProjectConfig,
  ProviderSnapshot
} from "../../shared/types";
import { translate } from "../i18n";

interface ProjectDialogProps {
  open: boolean;
  project: ProjectConfig | null;
  providers: Record<AgentId, ProviderSnapshot>;
  locale: Locale;
  onClose: () => void;
  onSave: (project: ProjectConfig) => Promise<void>;
  onBrowse: (current?: string) => Promise<string | null>;
}

export function ProjectDialog({
  open,
  project,
  providers,
  locale,
  onClose,
  onSave,
  onBrowse
}: ProjectDialogProps) {
  const [draft, setDraft] = useState<ProjectConfig>(() => project ?? newProject());
  const [saving, setSaving] = useState(false);
  const t = (key: string) => translate(locale, key);

  useEffect(() => {
    if (open) setDraft(structuredClone(project ?? newProject()));
  }, [open, project]);

  const quotaOptions = useMemo(
    () => providers[draft.agent].windows,
    [draft.agent, providers]
  );

  const update = <K extends keyof ProjectConfig>(key: K, value: ProjectConfig[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const updateAction = (id: string, patch: Partial<ProjectAction>) => {
    update(
      "actions",
      draft.actions.map((action) => (action.id === id ? { ...action, ...patch } : action))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(_event, data) => !data.open && onClose()}>
      <DialogSurface className="project-dialog">
        <DialogBody>
          <DialogTitle
            action={
              <Button appearance="subtle" icon={<Dismiss20Regular />} aria-label={t("close")} onClick={onClose} />
            }
          >
            {project ? t("editProject") : t("newProject")}
          </DialogTitle>
          <DialogContent className="project-dialog__content">
            <div className="form-grid form-grid--two">
              <Field label={t("projectName")} required>
                <Input
                  value={draft.name}
                  placeholder={t("projectNamePlaceholder")}
                  onChange={(_event, data) => update("name", data.value)}
                />
              </Field>
              <Field label={t("agent")} required>
                <Dropdown
                  value={agentLabel(draft.agent)}
                  selectedOptions={[draft.agent]}
                  onOptionSelect={(_event, data) => {
                    const agent = data.optionValue as AgentId;
                    const presets = defaultActions(agent);
                    setDraft((current) => ({
                      ...current,
                      agent,
                      // Only the agent-specific presets follow the agent; edited custom actions are left alone.
                      actions: current.actions.map((action) => {
                        if (action.id !== "loop" && action.id !== "goal") return action;
                        const preset = presets.find((item) => item.id === action.id);
                        return preset ? { ...action, prompt: preset.prompt } : action;
                      }),
                      automation: {
                        ...current.automation,
                        quotaWindowId: null,
                        armedResetAt: null,
                        lastFiredResetAt: null
                      }
                    }));
                  }}
                >
                  <Option value="codex">Codex</Option>
                  <Option value="claude">Claude Code</Option>
                  <Option value="antigravity">Antigravity</Option>
                </Dropdown>
              </Field>
            </div>

            <Field label={t("directory")} required>
              <div className="path-picker">
                <Input value={draft.cwd} onChange={(_event, data) => update("cwd", data.value)} />
                <Button
                  icon={<Folder20Regular />}
                  onClick={async () => {
                    const selected = await onBrowse(draft.cwd);
                    if (selected) update("cwd", selected);
                  }}
                >
                  {t("browse")}
                </Button>
              </div>
            </Field>

            <Field label={t("resumeTarget")} hint={t("resumeTargetHint")}>
              <Input
                value={draft.resumeTarget}
                onChange={(_event, data) => update("resumeTarget", data.value)}
              />
            </Field>

            <section className="form-section" aria-labelledby="action-buttons-heading">
              <div className="form-section__heading">
                <div>
                  <h3 id="action-buttons-heading">{t("actionButtons")}</h3>
                  <p>{t("actionButtonsHint")}</p>
                </div>
                <Button
                  appearance="subtle"
                  icon={<Add20Regular />}
                  onClick={() =>
                    update("actions", [
                      ...draft.actions,
                      {
                        id: crypto.randomUUID(),
                        label: { en: "Custom", "zh-TW": "自訂" },
                        prompt: "Continue with the next unfinished task.",
                        mode: "prompt",
                        confirmBeforeRun: false
                      }
                    ])
                  }
                >
                  {t("addAction")}
                </Button>
              </div>

              <div className="action-editor-list">
                {draft.actions.map((action) => (
                  <div className="action-editor" key={action.id}>
                    <div className="form-grid form-grid--two">
                      <Field label={t("englishLabel")} required>
                        <Input
                          value={action.label.en}
                          onChange={(_event, data) =>
                            updateAction(action.id, { label: { ...action.label, en: data.value } })
                          }
                        />
                      </Field>
                      <Field label={t("chineseLabel")} required>
                        <Input
                          value={action.label["zh-TW"]}
                          onChange={(_event, data) =>
                            updateAction(action.id, {
                              label: { ...action.label, "zh-TW": data.value }
                            })
                          }
                        />
                      </Field>
                    </div>
                    <Field label={t("prompt")} required>
                      <Textarea
                        resize="vertical"
                        value={action.prompt}
                        onChange={(_event, data) => updateAction(action.id, { prompt: data.value })}
                      />
                    </Field>
                    <div className="action-editor__options">
                      <Switch
                        checked={action.mode === "repeat-last"}
                        label={t("repeatLast")}
                        onChange={(_event, data) =>
                          updateAction(action.id, { mode: data.checked ? "repeat-last" : "prompt" })
                        }
                      />
                      <Switch
                        checked={action.confirmBeforeRun}
                        label={t("confirmBeforeRun")}
                        onChange={(_event, data) =>
                          updateAction(action.id, { confirmBeforeRun: data.checked })
                        }
                      />
                      <Button
                        appearance="subtle"
                        icon={<Delete20Regular />}
                        disabled={draft.actions.length <= 1}
                        aria-label={t("removeAction")}
                        onClick={() =>
                          update(
                            "actions",
                            draft.actions.filter((item) => item.id !== action.id)
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="form-section" aria-labelledby="automation-heading">
              <div className="form-section__heading">
                <div>
                  <h3 id="automation-heading">{t("resetAutomation")}</h3>
                  <p>{t("resetAutomationHint")}</p>
                </div>
                <Switch
                  checked={draft.automation.enabled}
                  label={draft.automation.enabled ? t("enabled") : t("disabled")}
                  onChange={(_event, data) =>
                    update("automation", {
                      ...draft.automation,
                      enabled: data.checked,
                      armedResetAt: null,
                      lastFiredResetAt: data.checked ? draft.automation.lastFiredResetAt : null
                    })
                  }
                />
              </div>
              <div className="form-grid form-grid--two">
                <Field label={t("quotaWindow")} required={draft.automation.enabled}>
                  <Dropdown
                    disabled={!draft.automation.enabled}
                    value={
                      quotaOptions.find((item) => item.id === draft.automation.quotaWindowId)?.label[locale] ?? ""
                    }
                    selectedOptions={draft.automation.quotaWindowId ? [draft.automation.quotaWindowId] : []}
                    placeholder={t("select")}
                    onOptionSelect={(_event, data) =>
                      update("automation", {
                        ...draft.automation,
                        quotaWindowId: data.optionValue ?? null,
                        armedResetAt: null,
                        lastFiredResetAt: null
                      })
                    }
                  >
                    {quotaOptions.map((window) => (
                      <Option key={window.id} value={window.id}>
                        {window.label[locale]}
                      </Option>
                    ))}
                  </Dropdown>
                </Field>
                <Field label={t("actionToRun")} required={draft.automation.enabled}>
                  <Dropdown
                    disabled={!draft.automation.enabled}
                    value={
                      draft.actions.find((item) => item.id === draft.automation.actionId)?.label[locale] ?? ""
                    }
                    selectedOptions={draft.automation.actionId ? [draft.automation.actionId] : []}
                    placeholder={t("select")}
                    onOptionSelect={(_event, data) =>
                      update("automation", { ...draft.automation, actionId: data.optionValue ?? null })
                    }
                  >
                    {draft.actions.map((action) => (
                      <Option key={action.id} value={action.id}>
                        {action.label[locale]}
                      </Option>
                    ))}
                  </Dropdown>
                </Field>
                <Field label={t("delaySeconds")}>
                  <Input
                    type="number"
                    min={0}
                    max={86400}
                    disabled={!draft.automation.enabled}
                    value={String(draft.automation.delaySeconds)}
                    onChange={(_event, data) =>
                      update("automation", {
                        ...draft.automation,
                        delaySeconds: Number(data.value)
                      })
                    }
                  />
                </Field>
                <Field label={t("graceMinutes")}>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    disabled={!draft.automation.enabled}
                    value={String(Math.round(draft.automation.graceSeconds / 60))}
                    onChange={(_event, data) =>
                      update("automation", {
                        ...draft.automation,
                        graceSeconds: Number(data.value) * 60
                      })
                    }
                  />
                </Field>
                <Field label={t("threshold")}>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!draft.automation.enabled}
                    value={String(draft.automation.onlyIfRemainingAtOrBelow ?? "")}
                    placeholder={t("noThreshold")}
                    onChange={(_event, data) =>
                      update("automation", {
                        ...draft.automation,
                        onlyIfRemainingAtOrBelow: data.value === "" ? null : Number(data.value)
                      })
                    }
                  />
                </Field>
              </div>
            </section>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button
              appearance="primary"
              disabled={saving || !draft.name.trim() || !draft.cwd.trim()}
              onClick={() => void handleSave()}
            >
              {t("save")}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function newProject(): ProjectConfig {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: "",
    agent: "codex",
    cwd: "",
    resumeTarget: "",
    actions: defaultActions("codex"),
    automation: { ...DEFAULT_AUTOMATION },
    lastPrompt: null,
    createdAt: now,
    updatedAt: now
  };
}

function agentLabel(agent: AgentId): string {
  if (agent === "claude") return "Claude Code";
  if (agent === "antigravity") return "Antigravity";
  return "Codex";
}
