import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  ProgressBar,
  Tooltip
} from "@fluentui/react-components";
import {
  PlugConnected20Regular,
  Info20Regular,
  Warning20Regular
} from "@fluentui/react-icons";
import type { Locale, ProviderSnapshot, ProviderStatus, QuotaWindow } from "../../shared/types";
import { formatRelative, formatReset } from "../format";
import { translate } from "../i18n";

interface ProviderCardProps {
  snapshot: ProviderSnapshot;
  locale: Locale;
  onConnectClaude: () => void;
}

export function ProviderCard({ snapshot, locale, onConnectClaude }: ProviderCardProps) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const t = (key: string) => translate(locale, key);
  const unavailable = snapshot.windows.every((window) => window.remainingPercent === null);
  return (
    <section className="provider-card" aria-labelledby={`provider-${snapshot.provider}`}>
      <header className="provider-card__header">
        <div>
          <div className="provider-card__title-row">
            <h2 id={`provider-${snapshot.provider}`}>{snapshot.displayName}</h2>
            {snapshot.experimental ? (
              <Tooltip content={t("experimental")} relationship="label">
                <Info20Regular className="muted-icon" aria-label={t("experimental")} />
              </Tooltip>
            ) : null}
          </div>
          <div className="provider-card__meta">
            {snapshot.plan ? <span>{snapshot.plan}</span> : null}
            <span>{snapshot.source}</span>
          </div>
        </div>
        <StatusBadge status={snapshot.status} locale={locale} />
      </header>

      {unavailable ? (
        <div className="provider-empty" role="status">
          <Warning20Regular aria-hidden />
          <p>{providerHint(snapshot.provider, locale)}</p>
          {snapshot.provider === "claude" && snapshot.status === "needs-setup" ? (
            <Button appearance="primary" icon={<PlugConnected20Regular />} onClick={onConnectClaude}>
              {t("connectClaude")}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="quota-list">
          {snapshot.windows.map((window) => (
            <QuotaRow key={window.id} window={window} locale={locale} now={now} />
          ))}
        </div>
      )}

      <footer className="provider-card__footer">
        <span>{t("lastUpdated")}</span>
        <strong>{formatRelative(snapshot.lastLiveAt, locale, now)}</strong>
      </footer>
    </section>
  );
}

function QuotaRow({ window, locale, now }: { window: QuotaWindow; locale: Locale; now: number }) {
  const remaining = window.remainingPercent;
  const tone = remaining === null ? "brand" : remaining <= 10 ? "error" : remaining <= 30 ? "warning" : "brand";
  return (
    <div className="quota-row">
      <div className="quota-row__top">
        <span className="quota-row__label">{window.label[locale]}</span>
        <span className="quota-row__value">
          {remaining === null ? translate(locale, "unknown") : `${Math.round(remaining)}%`}
          {remaining !== null ? <small>{translate(locale, "remaining")}</small> : null}
        </span>
      </div>
      <ProgressBar
        aria-label={`${window.label[locale]} ${remaining ?? 0}% ${translate(locale, "remaining")}`}
        value={(remaining ?? 0) / 100}
        max={1}
        color={tone}
        thickness="large"
      />
      <div className="quota-row__reset">
        <span>{translate(locale, "resets")}</span>
        <time dateTime={window.resetsAt ?? undefined}>{formatReset(window.resetsAt, locale, now)}</time>
      </div>
    </div>
  );
}

function StatusBadge({ status, locale }: { status: ProviderStatus; locale: Locale }) {
  const config: Record<ProviderStatus, { key: string; color: "success" | "informative" | "warning" | "danger" | "subtle" }> = {
    live: { key: "live", color: "success" },
    cached: { key: "cached", color: "informative" },
    "needs-setup": { key: "needsSetup", color: "warning" },
    unavailable: { key: "unavailable", color: "subtle" },
    unsupported: { key: "unsupported", color: "subtle" },
    error: { key: "error", color: "danger" }
  };
  const selected = config[status];
  return (
    <Badge appearance="tint" color={selected.color} size="medium">
      {translate(locale, selected.key)}
    </Badge>
  );
}

function providerHint(provider: ProviderSnapshot["provider"], locale: Locale): string {
  if (provider === "codex") return translate(locale, "codexUnavailable");
  if (provider === "claude") return translate(locale, "claudeUnavailable");
  return translate(locale, "antigravityUnavailable");
}
