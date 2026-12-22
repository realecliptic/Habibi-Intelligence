import { IMAGE_ERRORS, type ReplyError } from './image-generation/error-codes.ts';

/** Problems with replies, messages and saved chats. Every reference is listed in CHAT_ERRORS.md. */
export const CHAT_ERRORS: Record<string, ReplyError> = {
  invalid_text: { reference: 'CHAT-101', final: true, message: 'The message is empty or too long. Shorten it, then send it again.' },
  invalid_attachment: { reference: 'CHAT-102', final: true, message: 'An attachment can’t be used. Check its type and size, then attach it again.' },
  file_prompt_invalid: { reference: 'CHAT-103', final: true, message: 'Describe the file you want to create.' },
  provider_invalid_request: { reference: 'CHAT-104', final: true, message: 'The AI service couldn’t process this message. Shorten or reword it, then try again.' },
  provider_safety_blocked: { reference: 'CHAT-105', final: true, message: 'The AI service’s own safety filter stopped this reply. Try asking in a more general way.' },
  provider_quota_reached: { reference: 'CHAT-201', final: true, message: 'The AI usage limit has been reached. Daily limits reset at midnight UTC, monthly limits on the first of the month.' },
  provider_daily_allowance: { reference: 'CHAT-202', final: true, message: IMAGE_ERRORS.workers_ai_allowance.message },
  provider_rate_limited: { reference: 'CHAT-203', message: 'The AI service is limiting requests. Wait a minute, then try again. If you use your own API key, check its usage and billing.' },
  rate_limited: { reference: 'CHAT-204', message: 'Too many requests in a short time. Wait a minute, then try again.' },
  message_limit: { reference: 'CHAT-205', final: true, message: IMAGE_ERRORS.message_limit.message },
  conversation_limit: { reference: 'CHAT-206', final: true, message: 'You’ve reached the maximum number of chats. Delete one to make room.' },
  collaborator_limit: { reference: 'CHAT-207', final: true, message: IMAGE_ERRORS.image_collaborator_limit.message },
  attachment_capacity: { reference: 'CHAT-208', final: true, message: 'There’s no room for more files. Start a new chat, or delete an old one with files.' },
  provider_unavailable: { reference: 'CHAT-301', message: 'The AI model couldn’t reply. Try again in a moment.' },
  generation_timed_out: { reference: 'CHAT-302', message: 'Generation timed out. Try a shorter prompt or try again.' },
  provider_paused: { reference: 'CHAT-303', final: true, message: 'An administrator has paused this AI model. Start a new chat with another model, or come back later.' },
  provider_key_rejected: { reference: 'CHAT-304', final: true, message: 'The AI service refused the API key. Check or replace it in Settings → Integrations.' },
  provider_output_limit: { reference: 'CHAT-305', message: 'The reply was too long for the model. Ask for something shorter, or split it into parts.' },
  file_invalid: { reference: 'CHAT-306', message: 'The file couldn’t be finished. Try a shorter or more specific request.' },
  file_too_large: { reference: 'CHAT-307', final: true, message: 'This file is too large to create in one go. Ask for it in smaller parts.' },
  generation_connection_lost: { reference: 'CHAT-401', message: 'The connection to the reply was interrupted. You can try again.' },
  storage_unavailable: { reference: 'CHAT-402', message: 'The workspace can’t be reached. Check your connection, then try again.' },
  generation_in_progress: { reference: 'CHAT-403', final: true, message: 'A reply is already on its way in this chat. Wait for it to finish.' },
  conversation_changed: { reference: 'CHAT-404', final: true, message: 'This chat has changed on another device or tab. Reopen it, then try again.' },
  conversation_not_found: { reference: 'CHAT-405', final: true, message: 'This chat is no longer available. It may have been deleted, or you may have lost access.' },
  sign_in_required: { reference: 'CHAT-406', final: true, message: IMAGE_ERRORS.image_signed_out.message },
  share_view_only: { reference: 'CHAT-407', final: true, message: 'You can read this shared chat, but not change it. Ask its owner for editor access.' },
  share_key_consent: { reference: 'CHAT-408', final: true, message: 'The owner has not enabled use of their personal API key for editors.' },
};

const SAME_AS: Record<string, string> = {
  workers_ai_allowance: 'provider_daily_allowance',
  file_storage_limit: 'attachment_capacity',
  prompt_not_current: 'conversation_changed',
  conversation_conflict: 'conversation_changed',
  message_conflict: 'conversation_changed',
  message_not_found: 'conversation_changed',
};

export const knownChatError = (code: string): ReplyError | undefined => CHAT_ERRORS[SAME_AS[code] ?? code];

export const chatError = (code: string): ReplyError =>
  knownChatError(code) ?? { reference: 'CHAT-300', message: 'Something went wrong. Try again in a few minutes.' };
