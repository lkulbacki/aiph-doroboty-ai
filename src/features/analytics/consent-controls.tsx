import { useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { EditaurusCheckbox } from "@/components/editaurus/checkbox";
import { SecondaryButton } from "@/components/editaurus/secondary-button";
import { denied, effectivePreferences, type Preferences } from "./consent";
import { saveConsent, useConsent } from "./consent-store";

function Choices({
  value,
  disabled,
  onChange,
  compact = false,
}: {
  compact?: boolean;
  value: Preferences;
  disabled: boolean;
  onChange: (next: Preferences) => void;
}) {
  const id = useId();
  return (
    <div className="consent-choices">
      {(
        [
          [
            "analytics",
            "Analityka",
            "Odsłony, kliknięcia i zdarzenia pomagają ulepszać aplikację.",
          ],
          ["replay", "Nagrywanie sesji", "Odtwarzanie interfejsu z ukrywaniem prywatnych treści."],
        ] as const
      ).map(([key, label, help]) => (
        <div className="consent-choice" key={key}>
          <label htmlFor={`${id}-${key}`}>
            <EditaurusCheckbox
              id={`${id}-${key}`}
              checked={value[key]}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...value, [key]: checked })}
              aria-describedby={`${id}-${key}-help`}
            />
            <span>{label}</span>
          </label>
          <p id={`${id}-${key}-help`}>
            {compact
              ? key === "analytics"
                ? "Odsłony, kliknięcia i zdarzenia."
                : "Interfejs. Prywatne treści ukryte."
              : help}
          </p>
        </div>
      ))}
    </div>
  );
}
function StorageWarning() {
  return (
    <p role="alert">
      Nie udało się zapisać preferencji. Zbieranie jest wyłączone. Wybór może nie przetrwać
      odświeżenia. Udostępnij pamięć witryny lub usuń dane witryny w przeglądarce i spróbuj
      ponownie.
    </p>
  );
}
function BrowserWarning() {
  return (
    <p>
      Global Privacy Control (GPC) lub Do Not Track w przeglądarce blokuje zbieranie. Obie funkcje
      są teraz wyłączone, niezależnie od zapisanego wyboru.
    </p>
  );
}
export function PrivacySettings() {
  const consent = useConsent();
  const [message, setMessage] = useState("");
  return (
    <section
      className="editaurus-panel editaurus-settings-panel consent-settings mt-6"
      aria-labelledby="privacy-settings-title"
    >
      <h2 id="privacy-settings-title">Prywatność i analityka</h2>
      <p>
        PostHog pomaga nam ulepszać aplikację. Wybierz każdą funkcję osobno. Zmiany obowiązują od
        razu w tej przeglądarce i jej otwartych kartach.
      </p>
      {consent.blocked && <BrowserWarning />}
      <Choices
        value={effectivePreferences(consent)}
        disabled={consent.blocked}
        onChange={(next) => {
          const saved = saveConsent(next);
          setMessage(saved ? "Zapisano wybór prywatności." : "");
        }}
      />
      {consent.storageError && <StorageWarning />}
      {message && <p role="status">{message}</p>}
      <p>
        Wycofanie zgody zatrzymuje zbieranie i usuwa niewysłane dane. Nie usuwa automatycznie
        wcześniej zebranych danych. Reset i import scenariusza nie zmieniają zgód.{" "}
        <Link to="/polityka-prywatnosci">Informacje o prywatności</Link>
      </p>
    </section>
  );
}
export function ConsentBanner() {
  const consent = useConsent();
  return consent.decided ? null : <ConsentPrompt />;
}
function ConsentPrompt() {
  const consent = useConsent();
  const [selection, setSelection] = useState<Preferences>(denied);
  const region = useRef<HTMLElement>(null);
  const visible = !consent.decided;
  useLayoutEffect(() => {
    if (!visible || !region.current) return;
    const element = region.current;
    const update = () => {
      document.documentElement.style.setProperty(
        "--consent-space",
        `${element.offsetHeight + 24}px`,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--consent-space");
      if (element.contains(document.activeElement))
        document.getElementById("main")?.focus({ preventScroll: true });
    };
  }, [visible]);
  if (!visible) return null;
  function save(preferences: Preferences) {
    const focused = region.current?.contains(document.activeElement);
    const saved = saveConsent(preferences);
    // The nonmodal banner never takes focus on arrival. After its focused action
    // disappears, return to the current page's main landmark.
    if (saved && focused) document.getElementById("main")?.focus({ preventScroll: true });
  }
  return (
    <aside
      ref={region}
      className="editaurus-surface editaurus-panel consent-banner ph-no-capture"
      aria-labelledby="consent-title"
    >
      <div>
        <h2 id="consent-title">Twój wybór prywatności</h2>
        <p>
          PostHog pomaga ulepszać aplikację. Wybór zmienisz w{" "}
          <Link to="/app/settings">ustawieniach</Link>.{" "}
          <Link to="/polityka-prywatnosci">Informacje o prywatności</Link>
        </p>
      </div>
      {consent.blocked && <BrowserWarning />}
      <Choices
        compact
        value={consent.blocked ? denied : selection}
        disabled={consent.blocked}
        onChange={setSelection}
      />
      {consent.storageError && <StorageWarning />}
      <div className="consent-actions">
        <SecondaryButton onClick={() => save(denied)}>Odrzuć opcjonalne</SecondaryButton>
        <SecondaryButton onClick={() => save(consent.blocked ? denied : selection)}>
          Zapisz wybór
        </SecondaryButton>
        <SecondaryButton
          disabled={consent.blocked}
          onClick={() => save({ analytics: true, replay: true })}
        >
          Akceptuj wszystkie
        </SecondaryButton>
      </div>
    </aside>
  );
}
