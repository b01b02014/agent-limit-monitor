import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Dropdown,
  Field,
  Input,
  Option,
  Switch
} from "@fluentui/react-components";
import {
  Code20Regular,
  DataUsageSettings20Regular,
  FolderOpen20Regular,
  LockClosed20Regular,
  PlugConnected20Regular
} from "@fluentui/react-icons";
import type {
  AgentId,
  AppSettings,
  ClaudeBridgeState,
  CliStatus,
  Locale,
  ThemeMode
} from "../../shared/types";
import { translate } from "../i18n";

interface SettingsViewProps {
  settings: AppSettings;
  cli: Record<AgentId, CliStatus>;
  bridge: ClaudeBridgeState;
  appVersion: string;
  locale: Locale;
  onChange: (patch: Partial<AppSettings>) => void;
  onInstallBridge: () => void;
  onUninstallBridge: () => void;
  onOpenData: () => void;
}

export function SettingsView({
  settings,
  cli,
  bridge,
  appVersion,
  locale,
  onChange,
  onInstallBridge,
  onUninstallBridge,
  onOpenData
}: SettingsViewProps) {
  const t = (key: string) => translate(locale, key);
  const [pollValue, setPollValue] = useState(String(settings.pollIntervalSeconds));
  useEffect(() => setPollValue(String(settings.pollIntervalSeconds)), [settings.pollIntervalSeconds]);
  return (
    <div className="view-stack settings-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">{t("settings")}</p>
          <h1>{t("settingsTitle")}</h1>
          <p>{t("settingsSubtitle")}</p>
        </div>
      </header>

      <section className="settings-section">
        <div className="settings-section__title">
          <DataUsageSettings20Regular />
          <div><h2>{t("appearance")}</h2></div>
        </div>
        <div className="settings-grid">
          <Field label={t("language")}>
            <Dropdown
              value={settings.locale === "zh-TW" ? "繁體中文" : "English"}
              selectedOptions={[settings.locale]}
              onOptionSelect={(_event, data) => onChange({ locale: data.optionValue as Locale })}
            >
              <Option value="en">English</Option>
              <Option value="zh-TW">繁體中文</Option>
            </Dropdown>
          </Field>
          <Field label={t("theme")}>
            <Dropdown
              value={themeLabel(settings.theme, t)}
              selectedOptions={[settings.theme]}
              onOptionSelect={(_event, data) => onChange({ theme: data.optionValue as ThemeMode })}
            >
              <Option value="system">{t("systemTheme")}</Option>
              <Option value="light">{t("lightTheme")}</Option>
              <Option value="dark">{t("darkTheme")}</Option>
            </Dropdown>
          </Field>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section__title">
          <Code20Regular />
          <div><h2>{t("background")}</h2></div>
        </div>
        <div className="settings-list">
          <Field label={t("pollInterval")} className="settings-number">
            <Input
              type="number"
              min={90}
              max={3600}
              value={pollValue}
              onBlur={() => onChange({ pollIntervalSeconds: Number(pollValue) })}
              onChange={(_event, data) => setPollValue(data.value)}
            />
          </Field>
          <Switch checked={settings.keepInTray} label={t("keepInTray")} onChange={(_e, d) => onChange({ keepInTray: d.checked })} />
          <Switch checked={settings.launchAtLogin} label={t("launchAtLogin")} onChange={(_e, d) => onChange({ launchAtLogin: d.checked })} />
          <Switch checked={settings.preventSleepWhileRunning} label={t("preventSleep")} onChange={(_e, d) => onChange({ preventSleepWhileRunning: d.checked })} />
          <Switch checked={settings.notifyOnReset} label={t("notifyReset")} onChange={(_e, d) => onChange({ notifyOnReset: d.checked })} />
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section__title">
          <PlugConnected20Regular />
          <div><h2>{t("integrations")}</h2></div>
        </div>
        <div className="integration-list">
          <IntegrationRow name="Codex" status={cli.codex} detail={t("codexInfo")} locale={locale} />
          <div className="integration-row">
            <div className="integration-row__content">
              <div className="integration-row__heading">
                <strong>{t("claudeBridge")}</strong>
                <Badge color={bridge.installed ? "success" : "warning"} appearance="tint">
                  {bridge.installed ? t("installed") : t("notInstalled")}
                </Badge>
              </div>
              <p>{t("claudeBridgeInfo")}</p>
              <code>{bridge.settingsPath}</code>
            </div>
            <Button
              appearance={bridge.installed ? "secondary" : "primary"}
              disabled={!bridge.canInstall && !bridge.installed}
              onClick={bridge.installed ? onUninstallBridge : onInstallBridge}
            >
              {bridge.installed ? t("uninstall") : t("install")}
            </Button>
          </div>
          <IntegrationRow name="Antigravity" status={cli.antigravity} detail={t("antigravityInfo")} locale={locale} />
        </div>
      </section>

      <section className="settings-section privacy-panel">
        <div className="settings-section__title">
          <LockClosed20Regular />
          <div>
            <h2>{t("privacy")}</h2>
            <p>{t("privacyInfo")}</p>
          </div>
        </div>
        <Button icon={<FolderOpen20Regular />} onClick={onOpenData}>{t("openDataFolder")}</Button>
      </section>

      <p className="version-line">{t("appName")} {t("version")} {appVersion}</p>
    </div>
  );
}

function IntegrationRow({ name, status, detail, locale }: { name: string; status: CliStatus; detail: string; locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  return (
    <div className="integration-row">
      <div className="integration-row__content">
        <div className="integration-row__heading">
          <strong>{name}</strong>
          <Badge color={status.found ? "success" : "danger"} appearance="tint">
            {status.found ? t("installed") : t("cliMissing")}
          </Badge>
        </div>
        <p>{detail}</p>
        <code>{status.executable ?? t("unknown")}{status.version ? ` · ${status.version}` : ""}</code>
      </div>
    </div>
  );
}

function themeLabel(theme: ThemeMode, t: (key: string) => string): string {
  if (theme === "light") return t("lightTheme");
  if (theme === "dark") return t("darkTheme");
  return t("systemTheme");
}
