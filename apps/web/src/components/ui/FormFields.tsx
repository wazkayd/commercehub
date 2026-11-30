import { useId, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import ownStyles from "./FormFields.module.css";
import styles from "./TextField.module.css";

interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined }) => ReactNode;
}

/** Label, hint and error wiring shared by every kind of form control. */
function FieldShell({ label, hint, error, children }: FieldShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
      })}
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  label: string;
  hint?: string;
  error?: string;
}

export function SelectField({ label, hint, error, children, ...selectProps }: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(aria) => (
        <select className={`${styles.input} ${error ? styles.invalid : ""}`} {...aria} {...selectProps}>
          {children}
        </select>
      )}
    </FieldShell>
  );
}

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> {
  label: string;
  hint?: string;
  error?: string;
}

export function TextAreaField({ label, hint, error, rows = 5, ...textareaProps }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(aria) => (
        <textarea
          className={`${styles.input} ${ownStyles.textarea} ${error ? styles.invalid : ""}`}
          rows={rows}
          {...aria}
          {...textareaProps}
        />
      )}
    </FieldShell>
  );
}
