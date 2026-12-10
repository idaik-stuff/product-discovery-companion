import { FRAMEWORK_LABEL, FRAMEWORK_SCREENS, FRAMEWORK_STEPS, type FrameworkLine as Line, type FrameworkScreen } from "../shared/framework.ts";

/** CHG-045: the framework's icon: a small Opportunity Solution Tree, the same everywhere. */
export function FrameworkIcon() {
  return (
    <svg className="framework-icon" width="15" height="15" viewBox="0 0 16 16" role="img" aria-label={FRAMEWORK_LABEL}>
      <circle cx="8" cy="3" r="2" fill="currentColor" />
      <circle cx="3" cy="13" r="2" fill="currentColor" />
      <circle cx="8" cy="13" r="2" fill="currentColor" />
      <circle cx="13" cy="13" r="2" fill="currentColor" />
      <path d="M8 5v6M8 8H3v3M8 8h5v3" stroke="currentColor" strokeWidth="1.3" fill="none" />
    </svg>
  );
}

/**
 * CHG-045: under a title, what the framework recommends here and, when the app departs from it
 * on purpose, "This app: …". It informs; it never blocks. Nothing when there is no text.
 */
export function FrameworkLine({ step, screen }: { step?: number; screen?: FrameworkScreen }) {
  const line: Line | undefined = step !== undefined ? FRAMEWORK_STEPS[step] : screen ? FRAMEWORK_SCREENS[screen] : undefined;
  if (!line) return null;
  return (
    <p className="framework-line" aria-label="What the framework recommends" title={FRAMEWORK_LABEL}>
      <FrameworkIcon />
      <span>
        {line.text}
        {line.app && <span className="framework-app"> This app: {line.app}</span>}
      </span>
    </p>
  );
}
