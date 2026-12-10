/**
 * CHG-040a: the person icon: what a person wrote or changed next to the model's proposals (which
 * carry no mark). A white person on a solid green disc with a white ring and a thin dark outline,
 * so it reads on every background.
 */
export const PERSON_LABEL = "Written or changed by the team";

export function PersonIcon({ label = PERSON_LABEL }: { label?: string }) {
  return (
    <span className="person-icon" role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
        <circle cx="8" cy="5" r="3" fill="#fff" />
        <path fill="#fff" d="M2.5 14.5c0-3.2 2.5-5.3 5.5-5.3s5.5 2.1 5.5 5.3z" />
      </svg>
    </span>
  );
}
