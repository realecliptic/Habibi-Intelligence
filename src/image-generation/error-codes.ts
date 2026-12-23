export interface ReplyError {
  /** Shown on the card and listed in the docs, so a number must never be reused. */
  reference: string;
  /** What happened and what to do about it. Translated in every language pack. */
  message: string;
  /** Asking again with the same words or right away cannot help. */
  final?: true;
}

export const IMAGE_ERRORS: Record<string, ReplyError> = {
  image_prompt_invalid: { reference: 'IMG-101', final: true, message: 'The description is empty or too long. Use up to 2,048 characters.' },
  image_prompt_blocked: { reference: 'IMG-102', final: true, message: 'Our safety check refused this description because it could lead to an inappropriate image. Try a different subject.' },
  image_safety_blocked: { reference: 'IMG-103', final: true, message: 'The finished image didn’t pass our safety check, so it was discarded. Try describing it differently.' },
  // The same description can pass a second time, so asking again is offered. It never happens by itself.
  image_model_refused: { reference: 'IMG-104', message: 'Cloudflare’s safety filter refused this image. Logos and brand names can cause this. Try describing it without them.' },
  image_edit_unsupported: { reference: 'IMG-105', final: true, message: 'Create image makes new images from text. Editing images is unavailable in this workspace.' },
  image_sensitive: { reference: 'IMG-106', final: true, message: 'This image could be disturbing, so it wasn’t shown. “Reduce sensitive content” is on. Try a calmer version of your description.' },
  image_reference_missing: { reference: 'IMG-107', final: true, message: 'We couldn’t find reliable photos of this, so the image would be a guess. Check the name, or create it anyway.' },
  image_limit: { reference: 'IMG-201', final: true, message: 'The image limit has been reached. Daily limits reset at midnight UTC, monthly limits on the first of the month.' },
  workers_ai_allowance: { reference: 'IMG-202', final: true, message: 'Today’s free AI allowance, shared by everyone here, is used up. It resets at midnight UTC.' },
  image_provider_limit: { reference: 'IMG-203', message: 'Cloudflare is limiting image requests right now. Try again in a few minutes.' },
  image_rate_limited: { reference: 'IMG-204', message: 'Too many images were requested in a short time. Wait a minute, then try again.' },
  image_storage_limit: { reference: 'IMG-205', final: true, message: 'There’s no room for more images. Start a new chat, or delete an old one with images.' },
  message_limit: { reference: 'IMG-206', final: true, message: 'This chat is full. Start a new one to continue.' },
  image_collaborator_limit: { reference: 'IMG-207', final: true, message: 'You’ve used all the requests the chat’s owner allows you. Ask them to raise your limit.' },
  image_unavailable: { reference: 'IMG-301', message: 'Something went wrong and no image was made. Try again in a few minutes.' },
  image_busy: { reference: 'IMG-302', message: 'Cloudflare’s image service is busy right now. Try again in a few minutes.' },
  image_timed_out: { reference: 'IMG-303', message: 'The image took too long, so it was stopped. Try again in a moment.' },
  image_safety_unavailable: { reference: 'IMG-304', message: 'Our safety check couldn’t finish, so the image wasn’t shown. Try again in a moment.' },
  image_model_unavailable: { reference: 'IMG-305', final: true, message: 'The image model isn’t available to this workspace. An administrator needs to check it.' },
  image_invalid: { reference: 'IMG-306', message: 'The image arrived damaged or incomplete. Try again.' },
  image_disabled: { reference: 'IMG-307', final: true, message: 'Image creation is turned off for this workspace. An administrator can turn it on.' },
  image_reference_unavailable: { reference: 'IMG-308', message: 'Photos of this can’t be looked up right now, or the web search limit is reached. Try again later, or create it anyway as a guess.' },
  image_connection_lost: { reference: 'IMG-401', message: 'The connection was interrupted. Reload the chat to see if the image arrived before trying again.' },
  image_duplicate: { reference: 'IMG-402', final: true, message: 'This image was already requested. Reload the chat to see it.' },
  image_chat_changed: { reference: 'IMG-403', final: true, message: 'The chat has changed since you asked. Reload it, then try again.' },
  image_signed_out: { reference: 'IMG-404', final: true, message: 'Your session has ended. Sign in again, then retry.' },
};

/** General workspace failures that a person creating an image can run into, and what they mean there. */
const SAME_AS: Record<string, string> = {
  rate_limited: 'image_rate_limited',
  provider_rate_limited: 'image_rate_limited',
  provider_quota_reached: 'image_limit',
  provider_daily_allowance: 'image_limit',
  collaborator_limit: 'image_collaborator_limit',
  storage_unavailable: 'image_connection_lost',
  generation_in_progress: 'image_duplicate',
  prompt_not_current: 'image_chat_changed',
  conversation_changed: 'image_chat_changed',
  conversation_not_found: 'image_chat_changed',
  sign_in_required: 'image_signed_out',
};

export const imageError = (code: string): ReplyError =>
  IMAGE_ERRORS[SAME_AS[code] ?? code] ?? { reference: 'IMG-300', message: IMAGE_ERRORS.image_unavailable.message };
