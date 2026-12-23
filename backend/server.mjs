import { FLUX_USAGE_PROVIDER } from '../src/flux-contract.ts';
import { fluxAdapter, generateImage, imageAnalytics, imagePrompt, imageSettings, sendGeneratedImage, updateImageSettings } from './flux.mjs';
import { createServer } from 'node:http';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ACCOUNT_SECURITY, GOOGLE_CHALLENGE, GOOGLE_PENDING, GOOGLE_SESSION, IMPORT_LIMIT, TWO_FACTOR_VERIFY } from '../src/google-contract.ts';
import { accountRoute, exportAccount } from './account-routes.mjs';
import { enforceAuthLimit, googleVerifier, issueChallenge, pruneGoogleAuth, readSession, signIn } from './google-auth.mjs';
import {
  ACCENT_COLORS, BODY_LIMIT, CHAT_CONTEXT_MESSAGES, CHAT_TEXT_SIZES, CUSTOM_INSTRUCTIONS_LIMIT, FOLDER_COLORS, FOLDER_ICONS, GENERATION_LEASE_AGE,
  KEY_PROVIDERS, MEMORY_PATH, MESSAGE_LIMIT, PROVIDER_CHECK_PATH, RESPONSE_MODES, SAVE_PROVIDERS, SEARCH_MIN_LENGTH, SEARCH_QUERY_LIMIT,
  TEMPORARY_GENERATION_PATH, THEME_MODES, WORKSPACE_LANGUAGES,
} from '../src/workspace-contract.ts';
import { messageBodyLimit } from '../src/attachment-contract.ts';
import { validateAttachedText, validatedAttachments, validatedImage } from './attachments.mjs';
import { GEMMA_CONTEXT_CHARS } from '../src/gemma-relay-contract.ts';
import {
  appendMessage, createConversation, enforceRequestLimit, getConversation, listConversations,
  openWorkspace, searchConversations, transaction, WorkspaceError,
} from './storage.mjs';
import { hasWorkspaceLimits, pruneUsage } from './usage.mjs';
import { generationStatus, respondToConversation, respondToTemporaryChat, stopAccountGenerations, stopConversation } from './generation.mjs';
import { configuredHabibiKnowledge, createHabibiKnowledge } from './habibi-knowledge.mjs';
import { RISC_BACKEND_PATH, RISC_BODY_LIMIT } from '../src/risc-contract.ts';
import { accountProtection, applySecurityEvent, protectionOverview, recordRejection, securityEventVerifier } from './risc.mjs';
import { LESSONS_PATH } from '../src/lesson-contract.ts';
import { configuredLessonSchedule } from './lesson-schedule.mjs';
import { changeMemory, memoryState } from './account-memory.mjs';
import { deleteChatSummary, generateChatSummary, getChatSummary } from './chat-summaries.mjs';
import { translateSpeech } from './speech-translation.mjs';
import { SPEECH_TRANSLATION_PATH } from '../src/speech-contract.ts';
import {
  accessToShare, changeShare, changeSharedMessage, linkTarget, removeCollaborator, sharedConversation,
  sharedWithMe, sharingState,
} from './conversation-sharing.mjs';
import {
  branchConversation, editConversationMessage, listFolders, organizeConversation, removeFolder, saveFolder, setReplyFeedback,
} from './conversation-tools.mjs';
import { adapters } from './provider-contract.ts';
import { createCalendar } from './calendar/index.mjs';
import { pruneCalendar } from './calendar/proposals.mjs';
import { configuredCalendar } from './calendar/google.mjs';
import { createPlaces, locationHint, temporaryHint } from './places/index.mjs';
import { configuredPlaces } from './places/google.mjs';
import { prunePlaces } from './places/search.mjs';
import { LOCATION_ANSWER_PATH, PLACES_PATH } from '../src/location-contract.ts';
import { CALENDAR_PATH } from '../src/calendar-contract.ts';
import { gemmaAdapter } from './gemma.ts';
import { createExaSearch, updateWebSearchSettings, webSearchAnalytics } from './web-search.mjs';
import { configuredNotifications, notificationRoute, queueNotification, startPushDelivery } from './notifications.mjs';
import { NOTIFICATIONS_PATH } from '../src/notification-contract.ts';
import { sendGeneratedFile } from './generated-files.mjs';
import { adminOverview } from './admin-overview.mjs';
import { checkProvider } from './provider-connectivity.mjs';
import { selectProviderModel } from './provider-models.mjs';
import { beginTwoFactor, disableTwoFactor, enableTwoFactor, mfaEncryptionKey, securityStatus, verifyPendingTwoFactor } from './two-factor.mjs';
import {
  connectedProviders, integrationEncryptionKey, listConnections, personalAdapterFor, providerCredentialVersion,
  removeProviderKey, storeProviderKey, verifyIntegrationKey,
} from './provider-credentials.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

function fail(status, code) {
  throw new WorkspaceError(status, code);
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid_body');
  return value;
}

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(400, 'invalid_text');
  return value.trim();
}

function identifier(value) {
  if (typeof value !== 'string' || !uuid.test(value)) fail(400, 'invalid_id');
  return value;
}

function provider(value) {
  if (!SAVE_PROVIDERS.includes(value)) fail(400, 'invalid_provider');
  return value;
}

async function readBody(request, limit) {
  if (Number(request.headers['content-length']) > limit) fail(413, 'body_too_large');
  const chunks = [];
  let bytes = 0;
  // Node can send the rejection before closing a request with an oversized body.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) fail(413, 'body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(request, limit = BODY_LIMIT) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, 'json_required');
  const content = await readBody(request, limit);
  try {
    return object(JSON.parse(content));
  } catch {
    return fail(400, 'invalid_body');
  }
}

function message(value) {
  const body = object(value);
  const attachments = validatedAttachments(body.attachments);
  const image = body.imagePrompt === true;
  if (image && attachments.length) fail(400, 'image_edit_unsupported');
  return { id: identifier(body.id), text: image ? imagePrompt(body.text) : validateAttachedText(body.text, attachments),
    attachments, imagePrompt: image };
}

function temporaryContext(value) {
  if (!Array.isArray(value) || !value.length || value.length > CHAT_CONTEXT_MESSAGES) fail(400, 'invalid_chat_context');
  const messages = value.map((entry) => {
    const { role, text: content, originalText } = object(entry);
    if (role !== 'user' && role !== 'assistant') fail(400, 'invalid_chat_context');
    const combined = text(content, GEMMA_CONTEXT_CHARS);
    if (originalText !== undefined && (typeof originalText !== 'string' || originalText.length > GEMMA_CONTEXT_CHARS ||
      (combined !== originalText && !combined.startsWith(originalText + '\n')))) fail(400, 'invalid_chat_context');
    return { role, text: combined, originalText };
  });
  if (messages[0].role !== 'user' || messages.at(-1).role !== 'user' ||
      messages.reduce((total, item) => total + item.text.length, 0) > GEMMA_CONTEXT_CHARS) fail(400, 'invalid_chat_context');
  return messages;
}

function preferences(value) {
  const result = {};
  for (const [key, setting] of Object.entries(value)) {
    if (key === 'theme' && THEME_MODES.includes(setting)) result.theme = setting;
    else if (key === 'accentColor' && ACCENT_COLORS.includes(setting)) result.accentColor = setting;
    else if (key === 'language' && WORKSPACE_LANGUAGES.includes(setting)) result.language = setting;
    else if (key === 'chatTextSize' && CHAT_TEXT_SIZES.includes(setting)) result.chatTextSize = setting;
    else if (key === 'customInstructions' && (setting === null || (
      typeof setting === 'string' && setting.length <= CUSTOM_INSTRUCTIONS_LIMIT && setting.isWellFormed() &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(setting)
    ))) result.customInstructions = setting?.trim() || null;
    else if (['reduceMotion', 'highContrast', 'reduceSensitive'].includes(key) && typeof setting === 'boolean') result[key] = setting;
    else if (key === 'responseMode' && RESPONSE_MODES.includes(setting)) result.responseMode = setting;
    else if (key === 'provider') result.provider = provider(setting);
    else fail(400, 'invalid_preference');
  }
  return result;
}

function acceptableLimit(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(400, 'invalid_limit');
  return value;
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function providerState(db, owner) {
  const paused = new Set(db.prepare('SELECT provider FROM provider_limits WHERE paused = 1').all().map(({ provider }) => provider));
  const configured = [...new Set([...adapters.keys(), ...connectedProviders(db, owner)])];
  return { availableProviders: configured.filter((provider) => !paused.has(provider)),
    pausedProviders: configured.filter((provider) => paused.has(provider)) };
}

async function route(db, { method, path, owner, admin, subject, body, flux, webSearch }) {
  if (path === '/' && method === 'GET') {
    const account = db.prepare('SELECT preferences FROM accounts WHERE id = ?').get(owner);
    return {
      role: admin ? 'admin' : 'member',
      preferences: JSON.parse(account.preferences),
      conversations: listConversations(db, owner),
      activeGeneration: db.prepare('SELECT conversation FROM generations WHERE owner = ? AND completed = 0 AND started >= ? ORDER BY started DESC LIMIT 1')
        .get(owner, Date.now() - GENERATION_LEASE_AGE)?.conversation,
      folders: listFolders(db, owner),
      conversationTools: true,
      customInstructionsSupported: true,
      sensitiveContentSupported: true,
      memorySupported: true,
      summariesSupported: true,
      sharingSupported: true,
      uploadsSupported: true,
      imageGeneration: Boolean(flux) && imageSettings(db, true).personal,
      fileGeneration: true,
      webSearch: Boolean(webSearch),
      personalIntegrations: true,
      conversationSearch: true,
      regenerateReply: true,
      adminDashboard: admin || undefined,
      providerConnectivity: admin || undefined,
      providerModelManagement: admin || undefined,
      twoFactorSupported: true,
      ...providerState(db, owner),
    };
  }
  if (path === '/preferences' && method === 'GET') {
    return { preferences: JSON.parse(db.prepare('SELECT preferences FROM accounts WHERE id = ?').get(owner).preferences) };
  }
  if (path === '/preferences' && method === 'PATCH') {
    const changes = JSON.stringify(preferences(body));
    const updated = db.prepare('UPDATE accounts SET preferences = json_patch(preferences, ?) WHERE id = ? RETURNING preferences')
      .get(changes, owner);
    return { preferences: JSON.parse(updated.preferences) };
  }
  if (path === '/conversations' && method === 'POST') {
    return createConversation(db, owner, {
      id: identifier(body.id), title: text(body.title, 100), provider: provider(body.provider),
      firstMessage: body.firstMessage === undefined ? undefined : message(body.firstMessage),
    });
  }
  if (path === '/conversations/search') {
    if (method !== 'POST') fail(405, 'method_not_allowed');
    const query = text(body.query, SEARCH_QUERY_LIMIT);
    if (query.length < SEARCH_MIN_LENGTH) fail(400, 'invalid_text');
    return searchConversations(db, owner, query);
  }
  const folderPath = /^\/folders(?:\/([^/]+))?$/u.exec(path);
  if (folderPath) {
    const id = folderPath[1];
    if (id && method === 'DELETE') return { folders: removeFolder(db, owner, identifier(id)) };
    if ((!id && method === 'POST') || (id && method === 'PATCH')) {
      if (!FOLDER_COLORS.includes(body.color) || !FOLDER_ICONS.includes(body.icon)) fail(400, 'invalid_folder_style');
      return { folders: saveFolder(db, owner, { id: identifier(id ?? body.id), name: text(body.name, 48),
        color: body.color, icon: body.icon }, method === 'POST') };
    }
    return fail(405, 'method_not_allowed');
  }
  const chatTool = /^\/conversations\/([^/]+)\/(organize|branch|messages\/([^/]+)(\/feedback)?)$/u.exec(path);
  if (chatTool) {
    const [, rawId, action, rawMessage, feedbackPath] = chatTool;
    const id = identifier(rawId);
    if (action === 'organize' && method === 'PATCH') {
      const { pinned, archived, folderId } = body;
      if ((pinned !== undefined && typeof pinned !== 'boolean') || (archived !== undefined && typeof archived !== 'boolean')) {
        fail(400, 'invalid_conversation_organization');
      }
      return organizeConversation(db, owner, id, { pinned, archived,
        folderId: folderId == null ? folderId : identifier(folderId) });
    }
    if (action === 'branch' && method === 'POST') {
      return branchConversation(db, owner, id, identifier(body.messageId), identifier(body.id));
    }
    if (rawMessage && feedbackPath && method === 'PUT') {
      if (![null, 'up', 'down'].includes(body.feedback)) fail(400, 'invalid_feedback');
      return setReplyFeedback(db, owner, id, identifier(rawMessage), body.feedback);
    }
    if (rawMessage && !feedbackPath && method === 'PATCH') {
      return editConversationMessage(db, owner, id, identifier(rawMessage), body.text,
        text(body.updatedAt, 35), identifier(body.tailId));
    }
    return fail(405, 'method_not_allowed');
  }
  const conversation = /^\/conversations\/([^/]+)(?:\/(messages))?$/u.exec(path);
  if (conversation) {
    const [, rawId, action] = conversation;
    const id = identifier(rawId);
    if (action === 'messages' && method === 'POST') return appendMessage(db, owner, id, message(body));
    if (!action && method === 'GET') return getConversation(db, owner, id);
    if (!action && method === 'PATCH') {
      const title = text(body.title, 100);
      return transaction(db, () => {
        db.prepare('UPDATE conversations SET title = ?, updatedAt = ? WHERE owner = ? AND id = ?')
          .run(title, new Date().toISOString(), owner, id);
        return getConversation(db, owner, id);
      });
    }
    if (!action && method === 'DELETE') {
      const { changes } = db.prepare('DELETE FROM conversations WHERE owner = ? AND id = ?').run(owner, id);
      if (!changes) fail(404, 'conversation_not_found');
      return { deleted: true };
    }
    return fail(405, 'method_not_allowed');
  }
  if (path.startsWith('/admin/')) {
    if (!admin) fail(403, 'admin_required');
    if (path === '/admin/overview' && method === 'GET') return { ...await adminOverview(db), images: imageAnalytics(db, Boolean(flux)),
      webSearch: webSearchAnalytics(db, Boolean(webSearch)) };
    if (path === '/admin/images' && method === 'PUT') return updateImageSettings(db, body, Boolean(flux));
    if (path === '/admin/web-search' && method === 'PUT') return updateWebSearchSettings(db, body, Boolean(webSearch));
    if (path === PROVIDER_CHECK_PATH && method === 'POST') return checkProvider(db, { provider: provider(body.provider), owner, subject });
    if (path === '/admin/providers/model' && method === 'PUT') {
      return selectProviderModel(db, provider(body.provider), text(body.model, 200));
    }
    if (path === '/admin/providers' && method === 'PUT') {
      const selected = provider(body.provider);
      if (typeof body.paused !== 'boolean') fail(400, 'invalid_provider_state');
      if (!adapters.has(selected) && !KEY_PROVIDERS.includes(selected)) fail(409, 'provider_unavailable');
      db.prepare('UPDATE provider_limits SET paused = ? WHERE provider = ?').run(Number(body.paused), selected);
      return providerState(db, owner);
    }
    if (path === '/admin/limits' && method === 'GET') {
      return { limits: db.prepare('SELECT provider, perMinute, daily, monthly, globalMonthly FROM provider_limits WHERE provider <> ? ORDER BY provider')
        .all(FLUX_USAGE_PROVIDER).filter((row) => hasWorkspaceLimits(row.provider)) };
    }
    if (path === '/admin/limits' && method === 'PUT') {
      const selected = provider(body.provider);
      if (!hasWorkspaceLimits(selected)) fail(400, 'invalid_provider');
      const perMinute = acceptableLimit(body.perMinute, 60);
      const daily = acceptableLimit(body.daily, 1000);
      const monthly = acceptableLimit(body.monthly, 10000);
      const globalMonthly = acceptableLimit(body.globalMonthly, 100000);
      if (perMinute > daily || daily > monthly || monthly > globalMonthly) fail(400, 'invalid_limit');
      db.prepare('UPDATE provider_limits SET perMinute = ?, daily = ?, monthly = ?, globalMonthly = ? WHERE provider = ?')
        .run(perMinute, daily, monthly, globalMonthly, selected);
      return { updated: true };
    }
  }
  return fail(404, 'route_not_found');
}

function authCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function createWorkspaceServer({ db, key, usageKey, clientId, verifyGoogle = googleVerifier(clientId),
  verifySecurityEvent = securityEventVerifier(clientId), knowledge = createHabibiKnowledge(), flux, webSearch, push, lessonSchedule = () => null, calendarAccess, places = createPlaces(db, {}) }) {
  const validKey = (value) => /^[a-f0-9]{64}$/u.test(value ?? '');
  if (!validKey(key) || !validKey(usageKey) || key === usageKey) {
    throw new Error('Invalid workspace server configuration');
  }
  const auth = { clientId, verify: verifyGoogle };
  const mfaKey = mfaEncryptionKey(usageKey);
  const providerKey = integrationEncryptionKey(usageKey);
  const calendar = calendarAccess && createCalendar(db, calendarAccess, { usageKey, lessonSchedule });
  const expected = Buffer.from('Bearer ' + key);
  const server = createServer({ requestTimeout: 12_000, headersTimeout: 8000 }, async (request, response) => {
    try {
      const actual = Buffer.from(request.headers.authorization ?? '');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) fail(401, 'unauthorized');
      const method = request.method;
      if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) fail(405, 'method_not_allowed');
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      const token = request.headers['x-hi-session'];
      const subjectFor = (owner) => createHmac('sha256', usageKey).update(owner).digest('hex');
      const publicFile = /^\/public-share\/file\/([^/]+)\/([^/]+)$/u.exec(path);
      if ((path === '/public-share' || publicFile || path.startsWith('/public-share/image/')) && method === 'GET') {
        const link = request.headers['x-hi-share'];
        const source = request.headers['x-hi-auth-source'];
        if (typeof link !== 'string' || !/^[a-f0-9]{64}$/u.test(link) ||
            typeof source !== 'string' || source.length > 128) fail(404, 'conversation_not_found');
        enforceRequestLimit(db, (path === '/public-share' ? 'link:' : 'link-download:') + subjectFor(source), 30);
        let viewer;
        if (token) {
          try { viewer = readSession(db, token); } catch (error) {
            if (!(error instanceof WorkspaceError) || error.status !== 401) throw error;
          }
        }
        const target = linkTarget(db, link, viewer);
        if (publicFile) sendGeneratedFile(db, response, target.owner, target.conversation, identifier(publicFile[1]), identifier(publicFile[2]));
        else if (path !== '/public-share') sendGeneratedImage(db, response, target.owner, target.conversation, identifier(path.slice('/public-share/image/'.length)));
        else send(response, 200, sharedConversation(db, target.owner, target.conversation, null, 'viewer', request.headers['x-hi-revision']));
        return;
      }
      if (path === '/guest/image') {
        const source = request.headers['x-hi-auth-source'];
        if (typeof source !== 'string' || !/^[a-f0-9:.]{1,45}$/iu.test(source)) fail(403, 'invalid_auth_source');
        if (method === 'GET') send(response, 200, { enabled: Boolean(flux) && imageSettings(db, true).guest });
        else if (method === 'POST') {
          const subject = subjectFor('guest-image:' + source);
          enforceRequestLimit(db, subject, 5);
          const { prompt, attemptId, guess } = await readJson(request, 14_000);
          send(response, 200, await generateImage(db, { adapter: flux, subject, prompt, attemptId: identifier(attemptId), guest: true, lookup: Boolean(webSearch) && guess !== true }));
        } else fail(405, 'method_not_allowed');
        return;
      }
      if (path === RISC_BACKEND_PATH) {
        if (method !== 'POST') fail(405, 'method_not_allowed');
        const source = request.headers['x-hi-auth-source'];
        if (typeof source !== 'string' || !/^[a-f0-9:.]{1,45}$/iu.test(source)) fail(403, 'invalid_auth_source');
        enforceRequestLimit(db, 'risc:' + subjectFor(source), 60);
        let claims;
        try {
          claims = await verifySecurityEvent(await readBody(request, RISC_BODY_LIMIT));
        } catch (error) {
          if (error instanceof WorkspaceError && error.status === 400) {
            recordRejection(db, error.message);
            console.warn(JSON.stringify({ event: 'security_event_rejected', reason: error.message }));
          }
          throw error;
        }
        const { duplicate, results, effects } = applySecurityEvent(db, clientId, claims);
        for (const { kind, owner } of effects) {
          if (kind === 'sessions_ended') stopAccountGenerations(owner);
          // Whoever took over the account must not keep a way into the calendar.
          else if (kind === 'taken_over') await calendar?.disconnect(owner);
          else if (push) queueNotification(db, owner, 'security', randomUUID(), '/workspace?settings=security');
        }
        // The audit log records what happened, never the token or who it was about.
        for (const { type, outcome } of duplicate ? [{ type: 'duplicate', outcome: 'ignored' }] : results) {
          console.log(JSON.stringify({ event: 'security_event_received', type, outcome }));
        }
        send(response, 202, { accepted: true });
        return;
      }
      if (method === 'POST' && ['/auth/challenge', '/auth/google'].includes(path)) {
        const source = request.headers['x-hi-auth-source'];
        if (typeof source !== 'string' || !/^[a-f0-9:.]{1,45}$/iu.test(source)) fail(400, 'invalid_auth_source');
        enforceAuthLimit(db, subjectFor('auth:' + source));
        if (path === '/auth/challenge') {
          const { nonce, maxAge } = issueChallenge(db);
          send(response, 200, { nonce }, { 'Set-Cookie': authCookie(GOOGLE_CHALLENGE, nonce, maxAge) });
        } else {
          const credential = await readJson(request, 20_000);
          const session = await signIn(db, auth, credential, request.headers['x-hi-nonce'], token);
          const pending = session.twoFactorRequired;
          if (!pending && push) queueNotification(db, session.owner, 'security', randomUUID(), '/workspace?settings=security');
          send(response, 200, pending ? { twoFactorRequired: true } : { signedIn: true }, {
            'Set-Cookie': [authCookie(pending ? GOOGLE_PENDING : GOOGLE_SESSION, session.token, session.maxAge),
              authCookie(GOOGLE_CHALLENGE, '', 0), authCookie(pending ? GOOGLE_SESSION : GOOGLE_PENDING, '', 0)],
          });
        }
        return;
      }
      if (path === TWO_FACTOR_VERIFY && method === 'POST') {
        const body = await readJson(request);
        const identity = readSession(db, token, true);
        const session = verifyPendingTwoFactor(db, mfaKey, identity, subjectFor(identity.owner), body.code);
        if (push) queueNotification(db, identity.owner, 'security', randomUUID(), '/workspace?settings=security');
        send(response, 200, { signedIn: true }, {
          'Set-Cookie': [authCookie(GOOGLE_SESSION, session.token, session.maxAge), authCookie(GOOGLE_PENDING, '', 0)],
        });
        return;
      }
      const identity = readSession(db, token);
      const { owner } = identity;
      const accountId = request.headers['x-hi-account'];
      if (path === CALENDAR_PATH + '/callback' && method === 'POST') {
        // The browser comes back from Google without the account header. The state is bound to this session instead.
        if (!calendar) fail(404, 'route_not_found');
        const answer = await readJson(request);
        enforceRequestLimit(db, 'calendar-connect:' + subjectFor(owner), 10);
        send(response, 200, { result: await calendar.finish(identity, answer, () => readSession(db, token)) });
        return;
      }
      if (path === '/auth/session' && method === 'GET') {
        if (accountId !== undefined && accountId !== owner) fail(401, 'sign_in_required');
        send(response, 200, { signedIn: true, ...providerState(db, owner) });
        return;
      }
      if ((path !== '/' || method !== 'GET' || accountId !== undefined) && accountId !== owner) {
        fail(401, 'sign_in_required');
      }
      const body = (['POST', 'PATCH', 'PUT'].includes(method) || (method === 'DELETE' && path.startsWith('/sharing/manage/')))
        ? await readJson(request, path === '/conversations/import' ? IMPORT_LIMIT
          : messageBodyLimit(path, method)) : undefined;
      if (body) readSession(db, token);
      const subject = subjectFor(owner);
      const importing = path === '/conversations/import' && method === 'POST';
      enforceRequestLimit(db, importing ? 'import:' + subject : subject, importing ? 300 : 90);
      if (path === SPEECH_TRANSLATION_PATH && method === 'POST') {
        send(response, 200, await translateSpeech(db, response, { owner, subject, body, verify: () => readSession(db, token) }));
        return;
      }
      if (path === NOTIFICATIONS_PATH || path.startsWith(NOTIFICATIONS_PATH + '/')) {
        send(response, 200, await notificationRoute(db, push, identity, method, path, body));
        return;
      }
      const replyStatus = /^\/conversations\/([^/]+)\/generation\/([^/]+)$/u.exec(path);
      if (replyStatus && method === 'GET') {
        send(response, 200, generationStatus(db, owner, identifier(replyStatus[1]), identifier(replyStatus[2])));
        return;
      }
      const imageFile = /^\/generated-image\/([^/]+)\/([^/]+)\/([^/]+)$/u.exec(path);
      const fileDownload = /^\/generated-file\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/u.exec(path);
      if (fileDownload && method === 'GET') {
        const [fileOwner, conversation, messageId, fileId] = fileDownload.slice(1).map(identifier);
        if (fileOwner !== owner) accessToShare(db, identity, fileOwner, conversation);
        sendGeneratedFile(db, response, fileOwner, conversation, messageId, fileId);
        return;
      }
      if (imageFile && method === 'GET') {
        const imageOwner = identifier(imageFile[1]);
        const conversation = identifier(imageFile[2]);
        if (imageOwner !== owner) accessToShare(db, identity, imageOwner, conversation);
        sendGeneratedImage(db, response, imageOwner, conversation, identifier(imageFile[3]));
        return;
      }
      if (path === '/temporary/image' && method === 'POST') {
        send(response, 200, await generateImage(db, { adapter: flux, owner, subject, prompt: body.prompt,
          attemptId: identifier(body.attemptId), lookup: Boolean(webSearch) && body.guess !== true, verify: () => readSession(db, token) }));
        return;
      }
      const imageAction = /^\/conversations\/([^/]+)\/generate-image$/u.exec(path);
      if (imageAction && method === 'POST') {
        const id = identifier(imageAction[1]);
        send(response, 200, await generateImage(db, { adapter: flux, owner, subject, conversation: id,
          promptId: identifier(body.promptId), attemptId: identifier(body.attemptId), lookup: Boolean(webSearch) && body.guess !== true, verify: () => readSession(db, token),
          notify: push && ((kind, event) => queueNotification(db, owner, kind, event, '/workspace?conversation=' + id)) }));
        return;
      }
      if (path === '/sharing/incoming' && method === 'GET') {
        const owned = db.prepare('SELECT conversation FROM conversation_shares WHERE owner = ?').all(owner).map((row) => row.conversation);
        send(response, 200, { conversations: sharedWithMe(db, identity.email), owned });
        return;
      }
      const manageShare = /^\/sharing\/manage\/([^/]+)$/u.exec(path);
      if (manageShare) {
        const id = identifier(manageShare[1]);
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const before = push && email && db.prepare('SELECT role, requestLimit FROM conversation_collaborators WHERE owner = ? AND conversation = ? AND email = ?')
          .get(owner, id, email);
        const state = method === 'GET' ? sharingState(db, owner, id, usageKey)
          : changeShare(db, identity, id, usageKey, method, body);
        if (push && email && ['PUT', 'DELETE'].includes(method)) {
          const recipient = db.prepare('SELECT owner FROM google_accounts WHERE email = ?').get(email)?.owner;
          const after = state.collaborators.find((record) => record.email === email);
          if (recipient && (before?.role !== after?.role || before?.requestLimit !== after?.requestLimit)) {
            queueNotification(db, recipient, 'shared', randomUUID(), after ? '/workspace?conversation=' + id + '&owner=' + owner : '/workspace');
          }
        }
        send(response, 200, state);
        return;
      }
      const sharedPath = /^\/sharing\/([^/]+)\/([^/]+)(?:\/(leave|messages|generate|generate-image|stop)(?:\/([^/]+))?)?$/u.exec(path);
      if (sharedPath) {
        const [, account, conversation, operation, target] = sharedPath;
        const sharedOwner = identifier(account);
        const id = identifier(conversation);
        if (!operation && method === 'GET') {
          const { role } = accessToShare(db, identity, sharedOwner, id);
          send(response, 200, sharedConversation(db, sharedOwner, id, identity, role, request.headers['x-hi-revision'],
            Boolean(flux) && imageSettings(db, true).personal));
        } else if (operation === 'leave' && !target && method === 'DELETE') {
          const { role } = accessToShare(db, identity, sharedOwner, id);
          if (role === 'owner') fail(403, 'share_owner_cannot_leave');
          removeCollaborator(db, sharedOwner, id, identity.email);
          send(response, 200, { removed: true });
        } else if (operation === 'messages' && method === 'POST' && !target) {
          accessToShare(db, identity, sharedOwner, id, true);
          const entry = message(body);
          appendMessage(db, sharedOwner, id, { ...entry, actor: owner });
          if (push && owner !== sharedOwner) queueNotification(db, sharedOwner, 'collaboration', entry.id, '/workspace?conversation=' + id);
          const { role } = accessToShare(db, identity, sharedOwner, id);
          send(response, 200, sharedConversation(db, sharedOwner, id, identity, role, undefined,
            Boolean(flux) && imageSettings(db, true).personal));
        } else if (operation === 'messages' && target && ['PATCH', 'DELETE'].includes(method)) {
          accessToShare(db, identity, sharedOwner, id, true);
          send(response, 200, changeSharedMessage(db, sharedOwner, id, owner, identifier(target), method, body?.text));
        } else if (operation === 'generate-image' && !target && method === 'POST') {
          const { role } = accessToShare(db, identity, sharedOwner, id, true);
          const verify = () => accessToShare(db, readSession(db, token), sharedOwner, id, true);
          send(response, 200, await generateImage(db, { adapter: flux, owner: sharedOwner, subject: subjectFor(sharedOwner),
            conversation: id, promptId: identifier(body.promptId), attemptId: identifier(body.attemptId), lookup: Boolean(webSearch) && body.guess !== true, verify,
            notify: push && ((kind, event) => queueNotification(db, owner, kind, event,
              '/workspace?conversation=' + id + (owner === sharedOwner ? '' : '&owner=' + sharedOwner))),
            ...(role === 'editor' && { collaboration: { actor: owner, conversation: id, verify } }) }));
        } else if (operation === 'stop' && !target && method === 'POST') {
          accessToShare(db, identity, sharedOwner, id, true);
          send(response, 200, await stopConversation(sharedOwner, id, identifier(body.promptId), identifier(body.attemptId)));
        } else if (operation === 'generate' && !target && method === 'POST') {
          const { role } = accessToShare(db, identity, sharedOwner, id, true);
          const chat = db.prepare('SELECT provider FROM conversations WHERE owner = ? AND id = ?').get(sharedOwner, id);
          const verify = () => {
            const access = accessToShare(db, readSession(db, token), sharedOwner, id, true);
            if (access.role === 'editor' && chat.provider !== 'Gemma' && access.share.allowKey !== 1) fail(403, 'share_key_consent');
            return access;
          };
          verify();
          await respondToConversation(db, response, {
            owner: sharedOwner, subject: subjectFor(sharedOwner), id, prompt: identifier(body.promptId), tone: 'standard',
            attemptId: body.attemptId === undefined ? undefined : identifier(body.attemptId),
            adapterFor: (provider) => personalAdapterFor(db, sharedOwner, provider, providerKey),
            verify, keepOnDisconnect: true,
            notify: push && ((kind, event) => queueNotification(db, owner, kind, event,
              '/workspace?conversation=' + id + (owner === sharedOwner ? '' : '&owner=' + sharedOwner))),
            ...(role === 'editor' && { collaboration: { actor: owner, conversation: id, verify } }),
          });
        } else fail(405, 'method_not_allowed');
        return;
      }
      if (path === LESSONS_PATH && method === 'GET') {
        send(response, 200, { timetable: lessonSchedule(owner, new Date(), identity.email) });
        return;
      }
      if (path === MEMORY_PATH && method === 'GET') {
        send(response, 200, memoryState(db, owner));
        return;
      }
      if (path === MEMORY_PATH || path.startsWith(MEMORY_PATH + '/')) {
        const id = path === MEMORY_PATH ? undefined : identifier(path.slice(MEMORY_PATH.length + 1));
        send(response, 200, changeMemory(db, owner, method, id, body));
        return;
      }
      if (path === '/integrations' && method === 'GET') {
        send(response, 200, { connections: listConnections(db, owner), ...providerState(db, owner) });
        return;
      }
      if (path === CALENDAR_PATH || path.startsWith(CALENDAR_PATH + '/')) {
        if (!calendar) fail(404, 'route_not_found');
        if (path === CALENDAR_PATH + '/connect') enforceRequestLimit(db, 'calendar-connect:' + subject, 10);
        if (method === 'DELETE') stopAccountGenerations(owner);
        send(response, 200, await calendar.route(identity, method, path, body));
        return;
      }
      if (path === LOCATION_ANSWER_PATH || path.startsWith(PLACES_PATH + '/')) {
        send(response, 200, await places.route({ owner, subject }, method, path, body));
        return;
      }
      const integration = /^\/integrations\/([^/]+)$/u.exec(path);
      if (integration && ['PUT', 'DELETE'].includes(method)) {
        const selected = integration[1];
        if (!KEY_PROVIDERS.includes(selected)) fail(404, 'route_not_found');
        if (method === 'PUT') {
          enforceRequestLimit(db, 'integration:' + subject, 5);
          const expectedVersion = providerCredentialVersion(db, owner, selected);
          const apiKey = await verifyIntegrationKey(selected, body.key);
          readSession(db, token);
          storeProviderKey(db, owner, selected, apiKey, providerKey, expectedVersion);
        } else {
          removeProviderKey(db, owner, selected);
          stopAccountGenerations(owner, selected);
        }
        send(response, 200, { connections: listConnections(db, owner), ...providerState(db, owner) });
        return;
      }
      if (path === ACCOUNT_SECURITY && method === 'GET') {
        send(response, 200, { ...securityStatus(db, identity), crossAccountProtection: accountProtection(db, clientId, identity) });
        return;
      }
      if (method === 'POST' && path === ACCOUNT_SECURITY + '/setup') {
        send(response, 200, beginTwoFactor(db, mfaKey, identity));
        return;
      }
      if (method === 'POST' && [ACCOUNT_SECURITY + '/enable', ACCOUNT_SECURITY + '/disable'].includes(path)) {
        const action = path.endsWith('/enable') ? enableTwoFactor : disableTwoFactor;
        const status = action(db, mfaKey, identity, subject, body.code);
        stopAccountGenerations(owner);
        if (push) queueNotification(db, owner, 'security', randomUUID(), '/workspace?settings=security');
        send(response, 200, { ...status, crossAccountProtection: accountProtection(db, clientId, identity) });
        return;
      }
      if (path === '/account/export' && method === 'GET') {
        await exportAccount(db, response, { identity, subject, token, calendar });
        return;
      }
      const leaving = path === '/account' && method === 'DELETE' ? owner : path === '/admin/accounts' && body?.action === 'remove' && typeof body.email === 'string'
        ? db.prepare('SELECT owner FROM google_accounts WHERE email = ?').get(body.email.trim().toLowerCase())?.owner : undefined;
      const endCalendar = leaving && calendar?.release(leaving);
      const result = await accountRoute(db, { method, path, body, identity, token, subjectFor });
      if (result) await endCalendar?.();
      if (result) {
        const clear = result.signedOut || (path === '/account' && result.deleted);
        send(response, 200, result, clear ? { 'Set-Cookie': authCookie(GOOGLE_SESSION, '', 0) } : undefined);
        return;
      }
      const adapterFor = (selected) => personalAdapterFor(db, owner, selected, providerKey);
      const summaryPath = /^\/conversations\/([^/]+)\/summary$/u.exec(path);
      if (summaryPath) {
        const id = identifier(summaryPath[1]);
        if (method === 'POST') {
          send(response, 200, await generateChatSummary(db, response, { owner, id, subject, adapterFor, verify: () => readSession(db, token) }));
        } else {
          const chat = { ...getConversation(db, owner, id), owner };
          if (method === 'GET') send(response, 200, getChatSummary(db, chat));
          else if (method === 'DELETE') send(response, 200, deleteChatSummary(db, chat));
          else fail(405, 'method_not_allowed');
        }
        return;
      }
      if (path === TEMPORARY_GENERATION_PATH && method === 'POST') {
        await respondToTemporaryChat(db, response, { owner, subject, provider: provider(body.provider),
          tone: RESPONSE_MODES.includes(body.tone) ? body.tone : 'standard', messages: temporaryContext(body.messages),
          image: body.image === undefined ? undefined : validatedImage(body.image), hasAttachments: body.hasAttachments === true,
          attemptId: identifier(body.attemptId), adapterFor, knowledge, webSearch, calendar, places, location: temporaryHint(body.location), verify: () => readSession(db, token) });
        return;
      }
      const generatePath = method === 'POST' && /^\/conversations\/([^/]+)\/(generate|regenerate|stop)$/u.exec(path);
      if (generatePath) {
        const id = identifier(generatePath[1]);
        const prompt = identifier(body.promptId);
        if (generatePath[2] === 'stop') {
          const attemptId = body.attemptId === undefined ? undefined : identifier(body.attemptId);
          send(response, 200, await stopConversation(owner, id, prompt, attemptId));
          return;
        }
        const tone = RESPONSE_MODES.includes(body.tone) ? body.tone : 'standard';
        const replace = generatePath[2] === 'regenerate' ? identifier(body.replyId) : undefined;
        const attemptId = replace ? identifier(body.attemptId) : undefined;
        await respondToConversation(db, response, { owner, subject, id, prompt, tone, replace, attemptId, adapterFor, knowledge, webSearch, calendar, places, location: locationHint(body.location),
          keepOnDisconnect: true, verify: () => readSession(db, token),
          notify: push && ((kind, event) => queueNotification(db, owner, kind, event, '/workspace?conversation=' + id)) });
        return;
      }
      const content = await route(db, { method, path, owner, admin: identity.role === 'admin', subject, body, flux, webSearch });
      if (path === '/admin/overview') content.protection = protectionOverview(db, clientId);
      if (path === '/') {
        const { owner: accountId, email, displayName, picture, createdAt, lastSignIn } = identity;
        const profile = { email, displayName, picture, createdAt, lastSignIn };
        content.profile = { id: accountId, ...profile };
        if (calendar) content.calendarSupported = true;
        content.places = places.support;
      }
      send(response, 200, content);
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        console.error(JSON.stringify({ event: 'workspace_stream_failed' }));
        return;
      }
      if (error instanceof WorkspaceError) {
        const headers = error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {};
        if (error.status === 413) headers.Connection = 'close';
        send(response, error.status, { error: error.message, ...(error.reason && { reason: error.reason }) }, headers);
      } else {
        console.error(JSON.stringify({ event: 'workspace_request_failed' }));
        send(response, 500, { error: 'internal_error' });
      }
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  if (process.env.HI_GEMMA_ENABLED === 'true' && process.env.HI_WORKERS_FREE_VERIFIED === 'true') {
    adapters.set('Gemma', gemmaAdapter({
      key: process.env.HI_BACKEND_KEY ?? '',
    }));
  }
  const file = resolve(process.env.HI_DB_PATH ?? 'backend/data/workspace.sqlite');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const verifyGoogle = googleVerifier(process.env.GOOGLE_CLIENT_ID);
  const db = openWorkspace(file);
  const push = configuredNotifications();
  const stopPush = startPushDelivery(db, push);
  const prune = () => { pruneUsage(db); pruneGoogleAuth(db); pruneCalendar(db); prunePlaces(db); };
  prune();
  const retention = setInterval(prune, 60 * 60 * 1000);
  retention.unref();
  const server = createWorkspaceServer({
    db, key: process.env.HI_BACKEND_KEY, usageKey: process.env.HI_USAGE_KEY, clientId: process.env.GOOGLE_CLIENT_ID, verifyGoogle,
    knowledge: configuredHabibiKnowledge(process.env),
    flux: process.env.HI_WORKERS_FREE_VERIFIED === 'true' && process.env.HI_FLUX_ENABLED === 'true'
      ? fluxAdapter(process.env.HI_BACKEND_KEY) : undefined,
    webSearch: process.env.HI_WEB_SEARCH_ENABLED === 'true' ? createExaSearch(process.env.HI_BACKEND_KEY) : undefined, push,
    lessonSchedule: configuredLessonSchedule(process.env.HI_LESSON_SCHEDULE_FILE),
    calendarAccess: configuredCalendar(process.env),
    places: createPlaces(db, configuredPlaces(process.env)),
  });
  server.listen(Number(process.env.HI_BACKEND_PORT ?? 8788), '127.0.0.1', () => {
    console.log(JSON.stringify({ event: 'workspace_backend_ready', port: server.address().port }));
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { stopPush?.(); server.close(() => db.close()); });
  }
}
