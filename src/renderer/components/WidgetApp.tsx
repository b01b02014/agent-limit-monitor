import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppViewState, Locale, LocalizedText } from "../../shared/types";
import {
  buildWidgetView,
  type Availability,
  type WidgetProviderView,
  type WidgetView,
  type WidgetWindowView
} from "../../shared/widget-view";
import { formatClock, formatCountdown } from "../format";
import { translate } from "../i18n";

export default function WidgetApp() {
  const [state, setState] = useState<AppViewState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void window.agentLimit.getState().then(setState).catch(() => undefined);
    return window.agentLimit.subscribe(setState);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const locale: Locale = state?.settings.locale ?? "en";
  const t = useCallback((key: string) => translate(locale, key), [locale]);
  const dark = state
    ? state.settings.theme === "dark" || (state.settings.theme === "system" && systemDark)
    : systemDark;
  const compact = state?.settings.widgetCompact ?? false;
  const view: WidgetView | null = useMemo(() => (state ? buildWidgetView(state) : null), [state]);

  // Shrink-wrap the frameless window around whatever is currently rendered. The
  // gutter is the transparent ring around the panel that carries its drop shadow.
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element || !window.agentLimitWidget) return;
    const report = () => {
      const gutter = Number.parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      void window.agentLimitWidget?.setHeight(element.offsetHeight + gutter * 2).catch(() => undefined);
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [view, compact, message]);

  const guard = async (work: () => Promise<unknown>, successKey?: string) => {
    setBusy(true);
    try {
      await work();
      if (successKey) setMessage(t(successKey));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  if (!state || !view) {
    return (
      <div className="widget widget--loading" ref={rootRef}>
        <span>{translate(locale, "loading")}</span>
      </div>
    );
  }

  const project = view.project;
  const autoDueMs = project?.automation.dueAt ? Date.parse(project.automation.dueAt) : Number.NaN;
  const autoPending = Number.isFinite(autoDueMs) && autoDueMs > now;

  return (
    <div
      className={`widget${dark ? " widget--dark" : ""}${compact ? " widget--compact" : ""}`}
      ref={rootRef}
      data-availability={view.overall}
    >
      <header className="widget__bar">
        <div className="widget__grip" aria-hidden />
        <span className={`widget__dot widget__dot--${view.overall}`} aria-hidden />
        <strong className="widget__title">{t("widgetTitle")}</strong>
        <div className="widget__bar-actions">
          <IconButton
            label={t(view.refreshing ? "refreshing" : "refresh")}
            disabled={view.refreshing}
            onClick={() => void guard(() => window.agentLimit.refreshQuotas())}
          >
            {view.refreshing ? <Spinner /> : <RefreshIcon />}
          </IconButton>
          <IconButton
            label={compact ? t("widgetExpand") : t("widgetCollapse")}
            onClick={() => void guard(() => window.agentLimit.updateSettings({ widgetCompact: !compact }))}
          >
            {compact ? <ExpandIcon /> : <CollapseIcon />}
          </IconButton>
          <IconButton label={t("widgetOpenApp")} onClick={() => void window.agentLimit.openMainWindow()}>
            <WindowIcon />
          </IconButton>
          <IconButton label={t("widgetHide")} onClick={() => void window.agentLimit.setWidgetVisible(false)}>
            <CloseIcon />
          </IconButton>
        </div>
      </header>

      <div className="widget__providers">
        {view.providers.map((provider) => (
          <ProviderRow
            key={provider.provider}
            provider={provider}
            locale={locale}
            now={now}
            compact={compact}
            onSetUp={() => void window.agentLimit.openMainWindow()}
          />
        ))}
      </div>

      {project ? (
        <section className="widget__project">
          <div className="widget__project-head">
            <span className={`widget__dot widget__dot--${project.running ? "running" : "idle"}`} aria-hidden />
            {view.projectCount > 1 ? (
              // The dropdown already names the project, so do not print it twice.
              <select
                className="widget__select"
                aria-label={t("widgetProject")}
                title={project.project.cwd}
                value={project.project.id}
                onChange={(event) =>
                  void guard(() => window.agentLimit.updateSettings({ widgetProjectId: event.target.value }))
                }
              >
                {state.projects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            ) : (
              <strong title={project.project.cwd}>{project.project.name}</strong>
            )}
          </div>

          {project.automation.enabled ? (
            <p className="widget__auto">
              {project.automation.armed ? <span className="widget__armed">{t("widgetArmed")}</span> : null}
              {autoPending
                ? `${t("widgetAutoIn")} ${formatCountdown(autoDueMs - now, locale)}`
                : t("widgetAutoReady")}
              {project.automation.actionLabel ? ` · ${project.automation.actionLabel[locale]}` : ""}
            </p>
          ) : (
            <p className="widget__auto widget__auto--off">{t("widgetAutoOff")}</p>
          )}

          {project.running ? (
            <button
              type="button"
              className="widget__button widget__button--stop"
              onClick={() =>
                project.runningId ? void guard(() => window.agentLimit.stopRun(project.runningId!)) : undefined
              }
            >
              {t("stop")}
            </button>
          ) : (
            <div className="widget__actions">
              {project.project.actions.slice(0, compact ? 2 : 4).map((action, index) => (
                <button
                  key={action.id}
                  type="button"
                  className={`widget__button${index === 0 ? " widget__button--primary" : ""}`}
                  disabled={busy || !project.cliFound}
                  title={action.confirmBeforeRun ? t("confirmRun") : action.prompt}
                  onClick={() => {
                    if (action.confirmBeforeRun && !window.confirm(t("confirmRun"))) return;
                    void guard(
                      () => window.agentLimit.runAction(project.project.id, action.id),
                      "actionStarted"
                    );
                  }}
                >
                  {action.label[locale]}
                </button>
              ))}
            </div>
          )}
          {project.cliFound ? null : <p className="widget__warn">{t("cliMissing")}</p>}
        </section>
      ) : (
        <section className="widget__project">
          <p className="widget__auto widget__auto--off">{t("noProjectsShort")}</p>
          <button
            type="button"
            className="widget__button widget__button--primary"
            onClick={() => void window.agentLimit.openMainWindow()}
          >
            {t("addProject")}
          </button>
        </section>
      )}

      {message ? <p className="widget__message">{message}</p> : null}
    </div>
  );
}

function ProviderRow({
  provider,
  locale,
  now,
  compact,
  onSetUp
}: {
  provider: WidgetProviderView;
  locale: Locale;
  now: number;
  compact: boolean;
  onSetUp: () => void;
}) {
  const t = (key: string) => translate(locale, key);
  const visible = compact
    ? provider.windows.filter((window) => window.remainingPercent !== null).slice(0, 1)
    : provider.windows;
  const needsSetup = provider.availability === "unknown" && provider.status === "needs-setup";
  return (
    <div className="widget__provider">
      <div className="widget__provider-head">
        <span className={`widget__dot widget__dot--${provider.availability}`} aria-hidden />
        <strong>{provider.displayName}</strong>
        <span className="widget__provider-state">
          {needsSetup ? t("needsSetup") : availabilityLabel(provider.availability, locale)}
        </span>
      </div>
      {visible.length === 0 ? (
        needsSetup ? (
          <button type="button" className="widget__button widget__button--link" onClick={onSetUp}>
            {t("connectClaude")}
          </button>
        ) : (
          <p className="widget__provider-empty">{t("unknown")}</p>
        )
      ) : (
        visible.map((window) => (
          <QuotaLine key={window.id} window={window} locale={locale} now={now} />
        ))
      )}
    </div>
  );
}

function QuotaLine({ window, locale, now }: { window: WidgetWindowView; locale: Locale; now: number }) {
  const remaining = window.remainingPercent;
  const resetMs = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const pending = Number.isFinite(resetMs) && resetMs > now;
  const tone: Availability =
    remaining === null ? "unknown" : remaining <= 0 ? "blocked" : remaining <= 15 ? "limited" : "available";
  const resetLabel = translate(locale, "resets");
  return (
    <div className="widget__quota" title={pending ? `${resetLabel} ${formatClock(resetMs, locale)}` : undefined}>
      <div className="widget__quota-top">
        <span className="widget__quota-label">{labelOf(window.label, locale)}</span>
        {pending ? (
          <span className="widget__quota-clock">{formatCountdown(resetMs - now, locale)}</span>
        ) : (
          <span className="widget__quota-ready">
            {translate(locale, remaining === null ? "unknown" : "ready")}
          </span>
        )}
        <span className="widget__quota-value">
          {remaining === null ? translate(locale, "unknown") : `${Math.round(remaining)}%`}
        </span>
      </div>
      <div className="widget__track" role="presentation">
        <div className={`widget__fill widget__fill--${tone}`} style={{ width: `${Math.max(0, Math.min(100, remaining ?? 0))}%` }} />
      </div>
    </div>
  );
}

function labelOf(label: LocalizedText, locale: Locale): string {
  return label[locale] ?? label.en;
}

function availabilityLabel(availability: Availability, locale: Locale): string {
  if (availability === "available") return translate(locale, "widgetAvailable");
  if (availability === "limited") return translate(locale, "widgetLow");
  if (availability === "blocked") return translate(locale, "widgetBlocked");
  return translate(locale, "unknown");
}

function IconButton({
  label,
  children,
  disabled,
  onClick
}: {
  label: string;
  children: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="widget__icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden focusable="false">
      <path
        d="M8 3a5 5 0 1 0 4.6 3.05"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path d="M13 2.2v3.2h-3.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return <span className="widget__spinner" aria-hidden />;
}

function WindowIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden focusable="false">
      <rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.2 6.2h11.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden focusable="false">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden focusable="false">
      <path d="M4 6.5l4 3.5 4-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden focusable="false">
      <path d="M4 9.5l4-3.5 4 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
