export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const errors: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (!/[a-z]/.test(password)) {
    errors.push('Must include a lowercase letter.');
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('Must include an uppercase letter.');
  }
  if (!/[0-9]/.test(password)) {
    errors.push('Must include a number.');
  }
  return { valid: errors.length === 0, errors };
}

