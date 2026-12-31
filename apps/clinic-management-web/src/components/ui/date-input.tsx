import React, { type InputHTMLAttributes } from "react";
import { formatVietnamDateShort } from "../../lib/formatting/date-time";
import styles from "./ui.module.css";

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value"> & {
  value: string;
};

/** Keep native keyboard editing and date picker, including min/max constraints. */
export function DateInput({ value, ...props }: DateInputProps) {
  return (
    <span className={styles.dateField}>
      {value && <span aria-hidden>{formatVietnamDateShort(value)}</span>}
      <input type="date" value={value} {...props} />
    </span>
  );
}
