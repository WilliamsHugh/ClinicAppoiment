import React, { forwardRef } from "react";
import { Input } from "../../components/ui";

type Props = {
  value: string;
  onChange: (code: string) => void;
  disabled: boolean;
  error?: string;
};

export const TotpInput = forwardRef<HTMLInputElement, Props>(function TotpInput(
  { value, onChange, disabled, error }, ref,
) {
  return (
    <Input
      ref={ref}
      id="auth-totp"
      name="otp"
      label="Mã TOTP 6 số"
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="000000"
      value={value}
      onChange={event => onChange(event.target.value.replace(/\D/g, ""))}
      required
      disabled={disabled}
      error={error}
    />
  );
});
