"use client";

import { useT } from "../LocaleProvider";

/**
 * What an engine itself said when it went wrong, folded away under its own label.
 * It is for whoever mends the app and comes in the engine's own words, so it is kept out of the sentences a reader is given.
 */
export default function Technical({ text }: { text: string }) {
  const { t } = useT();
  if (!text.trim()) return null;
  return (
    <details className="project-technical">
      <summary>{t("project.run.technical")}</summary>
      <p><code lang="en" translate="no">{text}</code></p>
    </details>
  );
}
