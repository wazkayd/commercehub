import styles from "./QuantityStepper.module.css";

interface QuantityStepperProps {
  value: number;
  /** Highest value allowed; the plus button disables at this point. */
  max: number;
  onChange: (value: number) => void;
  /** What is being counted, for the buttons' accessible names: "Nova Headphones, Black". */
  itemLabel: string;
  disabled?: boolean;
}

export function QuantityStepper({ value, max, onChange, itemLabel, disabled = false }: QuantityStepperProps) {
  return (
    <div className={styles.stepper} role="group" aria-label={`Quantity of ${itemLabel}`}>
      <button
        type="button"
        className={styles.button}
        onClick={() => onChange(value - 1)}
        disabled={disabled || value <= 1}
        aria-label="Decrease quantity"
      >
        <span aria-hidden="true">−</span>
      </button>
      {/* Announced when it changes, so the result of pressing a button is heard. */}
      <span className={styles.value} aria-live="polite" aria-atomic="true">
        <span className="visually-hidden">Quantity: </span>
        {value}
      </span>
      <button
        type="button"
        className={styles.button}
        onClick={() => onChange(value + 1)}
        disabled={disabled || value >= max}
        aria-label="Increase quantity"
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}
