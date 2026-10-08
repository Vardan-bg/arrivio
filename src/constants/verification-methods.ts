export const VERIFICATION_METHODS = [
  {
    value: 'qr',
    labelKey: 'queue.verifQr',
    descriptionKey: 'queue.verifQrDesc',
  },
  {
    value: 'otp',
    labelKey: 'queue.verifOtp',
    descriptionKey: 'queue.verifOtpDesc',
  },
] as const;

export type VerificationMethod = (typeof VERIFICATION_METHODS)[number]['value'];
