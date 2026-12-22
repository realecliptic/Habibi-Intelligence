/** The reference shown on a failed image. Meanings are listed in FLUX_SETUP.md, so a number must never be reused. */
export const IMAGE_ERROR_CODES: Record<string, string> = {
  image_prompt_invalid: 'IMG-101',
  image_prompt_blocked: 'IMG-102',
  image_safety_blocked: 'IMG-103',
  image_model_refused: 'IMG-104',
  image_edit_unsupported: 'IMG-105',
  image_limit: 'IMG-201',
  workers_ai_allowance: 'IMG-202',
  image_provider_limit: 'IMG-203',
  image_rate_limited: 'IMG-204',
  image_storage_limit: 'IMG-205',
  message_limit: 'IMG-206',
  image_unavailable: 'IMG-301',
  image_busy: 'IMG-302',
  image_timed_out: 'IMG-303',
  image_safety_unavailable: 'IMG-304',
  image_model_unavailable: 'IMG-305',
  image_invalid: 'IMG-306',
  image_disabled: 'IMG-307',
  image_connection_lost: 'IMG-401',
  image_duplicate: 'IMG-402',
};

/** Undefined when nothing went wrong with the image itself, for example after Stop. */
export const imageErrorCode = (code: string) => code === 'stopped' ? undefined : IMAGE_ERROR_CODES[code] ?? 'IMG-300';
