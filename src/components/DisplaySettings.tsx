"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LOCALE_COOKIE, type Locale } from "@/lib/i18n";
import { BETA_FEATURES } from "@/lib/beta";
import { savePrefs } from "@/lib/prefs";
import { useBeta } from "./BetaProvider";
import { useT } from "./LocaleProvider";
import { usePrefs } from "./usePrefs";

function setLocaleCookie(next: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
}

function Switch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="display-setting">
      <span id={id}>{label}</span>
      <button
        type="button"
        className="display-switch"
        role="switch"
        aria-labelledby={id}
        aria-checked={checked}
        onClick={onChange}
      >
        <span aria-hidden="true" />
      </button>
    </div>
  );
}

export default function DisplaySettings() {
  const prefs = usePrefs();
  const { locale, t } = useT();
  const { beta, isOn, setFeature } = useBeta();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function update(next: Partial<typeof prefs>) {
    savePrefs({ ...prefs, ...next });
  }

  function changeLocale(next: Locale) {
    setLocaleCookie(next);
    router.refresh();
  }

  return (
    <div className="display-settings" ref={wrapperRef}>
      <button
        ref={buttonRef}
        type="button"
        className="display-toggle"
        aria-expanded={open}
        aria-controls="display-settings-panel"
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M3 6h7M15 6h2M3 14h2M10 14h7" /><circle cx="12.5" cy="6" r="2.3" /><circle cx="7.5" cy="14" r="2.3" /></svg>
        <span>{t("display.button")}</span>
      </button>
      <section
          id="display-settings-panel"
          className="display-panel"
          aria-labelledby="display-settings-title"
          hidden={!open}
        >
          <h2 id="display-settings-title">{t("display.title")}</h2>
          <fieldset className="display-setting display-language">
            <legend>{t("display.language")}</legend>
            <div className="display-language-options" role="radiogroup" aria-label={t("display.language")}>
              {(["en", "es"] as const).map((option) => (
                <label className="display-language-option" key={option}>
                  <input
                    type="radio"
                    name="display-language"
                    value={option}
                    checked={locale === option}
                    onChange={() => changeLocale(option)}
                  />
                  <span>{t(option === "en" ? "language.en" : "language.es")}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Switch
            id="display-beginner-label"
            label={t("display.beginner")}
            checked={prefs.beginner}
            onChange={() => update({ beginner: !prefs.beginner })}
          />
          <Switch
            id="display-contrast-label"
            label={t("display.contrast")}
            checked={prefs.contrast}
            onChange={() => update({ contrast: !prefs.contrast })}
          />
          <div className="display-setting display-setting-motion">
            <span id="display-motion-label">{t("display.motion")}</span>
            <button
              type="button"
              className="display-switch"
              role="switch"
              aria-labelledby="display-motion-label"
              aria-checked={prefs.motion === "reduce"}
              onClick={() => update({ motion: prefs.motion === "reduce" ? "system" : "reduce" })}
            >
              <span aria-hidden="true" />
            </button>
            <small>{t("display.motionHint")}</small>
          </div>
          {beta && (
            <div className="beta-tester-section">
              <h3>{t("beta.settings.title")}</h3>
              {BETA_FEATURES.map((feature) => {
                const labelId = `beta-feature-${feature.id}`;
                const descriptionId = `${labelId}-description`;
                return (
                  <div className="beta-feature-setting" key={feature.id}>
                    <span id={labelId}>{t(feature.titleKey)}</span>
                    <button
                      type="button"
                      className="display-switch"
                      role="switch"
                      aria-labelledby={labelId}
                      aria-describedby={descriptionId}
                      aria-checked={isOn(feature.id)}
                      onClick={() => setFeature(feature.id, !isOn(feature.id))}
                    >
                      <span aria-hidden="true" />
                    </button>
                    <small id={descriptionId}>{t(feature.descKey)}</small>
                  </div>
                );
              })}
              <a className="beta-leave-link" href="/beta?leave=1">
                {t("beta.settings.leave")}
              </a>
            </div>
          )}
          <Link className="display-glossary-link" href="/glossary" onClick={() => setOpen(false)}>
            {t("display.glossary")}
          </Link>
      </section>
    </div>
  );
}
