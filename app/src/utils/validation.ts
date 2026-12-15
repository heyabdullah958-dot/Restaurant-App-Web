/**
 * Shared input validators for GetFood Customer App.
 * Matches Partner app Pakistani mobile rules & prevents invalid placeholder checkouts.
 */

const PK_MOBILE_REGEX = /^(\+92|92|0)3\d{9}$/;

export interface PhoneValidationResult {
  isValid: boolean;
  normalized: string;
  error: string | null;
}

export function normalizePakistaniPhone(raw: string): string {
  const cleaned = (raw || '').replace(/[\s\-().]/g, '');
  if (/^\+923\d{9}$/.test(cleaned)) {
    return `0${cleaned.slice(3)}`;
  }
  if (/^923\d{9}$/.test(cleaned)) {
    return `0${cleaned.slice(2)}`;
  }
  return cleaned;
}

export function validatePakistaniPhone(raw: string): PhoneValidationResult {
  const stripped = (raw || '').replace(/[\s\-().]/g, '');
  if (!stripped) {
    return {
      isValid: false,
      normalized: '',
      error: 'Phone number is required (e.g. 03001234567 or +923001234567).',
    };
  }
  if (!PK_MOBILE_REGEX.test(stripped)) {
    return {
      isValid: false,
      normalized: stripped,
      error: 'Enter a valid 11-digit Pakistani mobile number (03XXXXXXXXX or +923XXXXXXXXX).',
    };
  }
  const normalized = normalizePakistaniPhone(stripped);
  const subscriberDigits = normalized.slice(2);
  if (/^(\d)\1{8}$/.test(subscriberDigits)) {
    return {
      isValid: false,
      normalized,
      error: 'Please enter a valid mobile number (repeated dummy digits are not allowed).',
    };
  }
  return {
    isValid: true,
    normalized,
    error: null,
  };
}

export interface AddressValidationResult {
  isValid: boolean;
  cleaned: string;
  error: string | null;
}

export function validateDeliveryAddress(raw: string): AddressValidationResult {
  const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return {
      isValid: false,
      cleaned: '',
      error: 'Delivery address is required (include house/street and area).',
    };
  }
  if (cleaned.length < 10) {
    return {
      isValid: false,
      cleaned,
      error: 'Delivery address is too short (minimum 10 characters, including house/street and area).',
    };
  }
  const words = cleaned.split(/\s+/).filter((w) => /[a-zA-Z0-9\u0600-\u06FF]/.test(w));
  if (words.length < 2) {
    return {
      isValid: false,
      cleaned,
      error: 'Enter at least 2 words (e.g. House 5, Block B, Gulberg).',
    };
  }
  const lettersOrDigits = cleaned.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '');
  if (lettersOrDigits.length < 8) {
    return {
      isValid: false,
      cleaned,
      error: 'Please enter a valid street and area for delivery.',
    };
  }
  return {
    isValid: true,
    cleaned,
    error: null,
  };
}
