"use client";

import { useEffect, useRef, useState } from "react";
import { registerCurrentShareBuilder, shareUrl, type SharePayload } from "@/lib/share";
import { useT } from "./LocaleProvider";

export default function ShareButton({
  build,
  label,
  disabledReason,
}: {
  build: () => SharePayload;
  label: string;
  disabledReason?: string;
}) {
  const { t } = useT();
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [long, setLong] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (disabledReason) return;
    return registerCurrentShareBuilder(window.location.pathname, build);
  }, [build, disabledReason]);

  useEffect(() => {
    if (!link) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [link]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  async function share() {
    setCopied(false);
    setLink("");
    const url = shareUrl(
      window.location.origin,
      `${window.location.pathname}${window.location.search}`,
      build(),
    );
    setLong(url === null);
    if (url === null) return;

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("share.experimentTitle"), url });
        return;
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          error.name === "AbortError"
        ) {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setLink(url);
    }
  }

  return (
    <div className="share-actions">
      <button
        className="button button-secondary share-button"
        type="button"
        disabled={Boolean(disabledReason)}
        title={disabledReason}
        aria-label={disabledReason ?? label}
        onClick={() => void share()}
      >
        {disabledReason ?? label}
      </button>
      {long && <span className="share-status" role="alert">{t("share.tooLong")}</span>}
      {copied && <span className="share-status" aria-live="polite">{t("share.linkCopied")}</span>}
      {link && (
        <input
          ref={inputRef}
          className="input share-link-input"
          type="text"
          aria-label={t("share.linkLabel")}
          readOnly
          value={link}
        />
      )}
    </div>
  );
}
