// What the window does with a URL a page tries to open. Pure, so `npm test` covers it.
//
//   'gateway'     agent-getway.f-proj.com over https: loads in the window.
//   'download'    a file the agent sent into a chat (agent-getway#223), on the gateway:
//                 /api/web/chats/<chat>/files/<file>. Never loaded in the window and never handed
//                 to the system browser, which has no sign-in for it: the app downloads it with
//                 its own session (main.js saveDownloads).
//   'signed_out'  auth.f-proj.com/logout…: the gateway's Sign out link. The app revokes its
//                 token and shows its start page.
//   'expired'     any other auth.f-proj.com page: the gateway sends a session that ended to
//                 /login?rd=… (a 302 on a page load, or ui/src/session.js on a 401). The app
//                 forgets the token and shows its start page. auth.f-proj.com's own pages never
//                 load inside the window: signing in happens in the system browser (oauth.js).
//   'external'    any other http(s) or mailto: URL: opens in the system browser.
//   'block'       everything else (file:, javascript:, data:, custom schemes): nothing happens.
//
// This mirrors the Android app's SignInGuardPlugin.java and its allowNavigation.
import { AUTH_HOST, GATEWAY_HOST, SCHEME } from './config.js';

const GATEWAY_FILE = /^\/api\/web\/chats\/[^/]+\/files\/[^/]+$/; // agent-getway agent_files.file_url

export function classify(raw) {
  let u;
  try { u = new URL(raw); } catch { return 'block'; }
  const host = u.hostname.toLowerCase();
  if (u.protocol === 'https:' && host === GATEWAY_HOST && !u.username && !u.password) {
    return GATEWAY_FILE.test(u.pathname) ? 'download' : 'gateway';
  }
  if ((u.protocol === 'https:' || u.protocol === 'http:') && host === AUTH_HOST) {
    return u.pathname.startsWith('/logout') ? 'signed_out' : 'expired';
  }
  if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:') return 'external';
  return 'block';
}

const CHAT_ID = /^[0-9a-f]{24}$/;

/** The chat a gateway URL has open (https://agent-getway.f-proj.com/#/chat/<id>), or null. */
export function openChatId(raw) {
  if (classify(raw) !== 'gateway') return null;
  const hash = new URL(raw).hash;
  const m = /^#\/chat\/([^/?#]+)/.exec(hash);
  if (!m) return null;
  let id;
  try { id = decodeURIComponent(m[1]); } catch { return null; }
  return CHAT_ID.test(id) ? id : null;
}

export const isChatId = (id) => typeof id === 'string' && CHAT_ID.test(id);

/**
 * The chat a Getway topic link opens (issue #9), or null. A topic link is one of:
 *   https://agent-getway.f-proj.com/#/chat/<id>   the web chat's route today (HashRouter)
 *   https://agent-getway.f-proj.com/chat/<id>     the path form (agent-getway#308, live since #311):
 *                                                 Android App Links match paths, never #fragments
 *   getway-chat://chat/<id>                       this app's own scheme, which the OS hands to it
 * with <id> a 24-hex chat id. Anything else, the gateway's other pages included, is not one.
 */
export function topicChatId(raw) {
  const fromHash = openChatId(raw);
  if (fromHash) return fromHash;
  let u;
  try { u = new URL(raw); } catch { return null; }
  let m = null;
  if (classify(raw) === 'gateway' && !u.hash) m = /^\/chat\/([0-9a-f]{24})\/?$/.exec(u.pathname);
  else if (u.protocol === `${SCHEME}:` && u.hostname === 'chat' && !u.username && !u.password && !u.port) {
    m = /^\/([0-9a-f]{24})\/?$/.exec(u.pathname);
  }
  return m ? m[1] : null;
}

const SESSION_ID = /^[0-9a-fA-F-]{8,64}$/; // agent-getway webchat/links.py SESSION_ID_RE

/**
 * The other topic link agent-getway#311 shipped, https://agent-getway.f-proj.com/chat/s/<session id>
 * (issue #11): the link an agent hands back for "find the topic where we discussed X". Only the
 * server knows the chat that session talks in, and answers the link with a 302 to /#/chat/<id>.
 * So the app loads the link itself, and this returns the URL to load (rebuilt on the gateway
 * host, without query or port), or null. <session id> is one path segment as agent-getway stores
 * one (8-64 hex digits and dashes); https on the gateway host, no userinfo, no #fragment.
 */
export function topicSessionUrl(raw) {
  if (classify(raw) !== 'gateway') return null;
  const u = new URL(raw);
  if (u.hash) return null;
  const m = /^\/chat\/s\/([^/]+)\/?$/.exec(u.pathname);
  if (!m) return null;
  let id;
  try { id = decodeURIComponent(m[1]); } catch { return null; }
  return SESSION_ID.test(id) ? `https://${GATEWAY_HOST}/chat/s/${id}` : null;
}

// A message's or an agent file's id (agent-getway webchat/links.py ITEM_ID, ui/src/chatLink.js ITEM_ID_RE).
const ITEM_ID = /^[0-9A-Za-z_-]{1,64}$/;

/** One path segment, percent-decoded, or null if it does not decode. */
function decoded(seg) {
  try { return decodeURIComponent(seg); } catch { return null; }
}

/**
 * The attachment part after /m/<message id> (`/image/<n>`, `/voice`, `/file/<id>`, already split
 * into segments), as [path tail, the page's `a=` value]; ['', ''] for none; null for anything else.
 */
function attachmentOf(segs) {
  if (segs.length === 0) return ['', ''];
  const [part, key] = segs.map(decoded);
  if (segs.length === 1 && part === 'voice') return ['/voice', 'voice'];
  if (segs.length !== 2) return null;
  if (part === 'image' && /^\d{1,4}$/.test(key || '')) {
    const n = String(Number(key));
    return [`/image/${n}`, `image:${n}`];
  }
  if (part === 'file' && ITEM_ID.test(key || '')) return [`/file/${key}`, `file:${key}`];
  return null;
}

/** The page's `a=` value (`image:<n>`, `voice`, `file:<id>`) back into a path tail, or null. */
function attachmentParam(value) {
  if (value === 'voice') return attachmentOf(['voice']);
  const m = /^(image|file):([^:]+)$/.exec(value || '');
  return m ? attachmentOf([m[1], m[2]]) : null;
}

/**
 * A link to one message of a chat, or to one attachment of it (agent-getway#316), as
 * {chatId, url}: the chat it is in and the URL the window loads for it; or null. The forms:
 *   https://agent-getway.f-proj.com/chat/<chat id>/m/<message id>            the message
 *     …/image/<n>   image n the operator sent;   …/voice   their recording;
 *     …/file/<id>   a file the agent sent
 *   getway-chat://chat/<chat id>/m/<message id>[…]   the same, through this app's own scheme
 *   https://agent-getway.f-proj.com/#/chat/<chat id>?m=<message id>[&a=image:<n>|voice|file:<id>]
 *                                    the web chat's route for it, which the gateway 302s the path to
 * The path forms load as the path on the gateway (the server answers with that route: links.py
 * message_app_path), the route form as the route with its ?m=&a= query. Both are rebuilt from the
 * checked parts on the gateway host (no port, userinfo or other query), like topicSessionUrl.
 * <chat id> is 24 hex, a message or file id [0-9A-Za-z_-]{1,64}, <n> 1-4 digits. Anything else
 * under /chat/ is not one: an unknown or extra segment, or an `a=` the page would not open, which
 * keeps only the message.
 */
export function messageLink(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  const kind = classify(raw);
  if (kind === 'gateway' && u.hash) {
    const m = /^#\/chat\/([0-9a-f]{24})\?([^#]*)$/.exec(u.hash);
    if (!m || u.pathname !== '/') return null;
    const q = new URLSearchParams(m[2]);
    const messageId = q.get('m');
    if (!messageId || !ITEM_ID.test(messageId)) return null;
    const query = new URLSearchParams({ m: messageId });
    const a = q.has('a') ? attachmentParam(q.get('a')) : null;
    if (a) query.set('a', a[1]);
    return { chatId: m[1], url: `https://${GATEWAY_HOST}/#/chat/${m[1]}?${query}` };
  }
  let rest;
  if (kind === 'gateway') {
    if (!u.pathname.startsWith('/chat/')) return null;
    rest = u.pathname.slice('/chat/'.length);
  } else if (u.protocol === `${SCHEME}:` && u.hostname === 'chat' && !u.username && !u.password && !u.port && !u.hash) {
    rest = u.pathname.slice(1);
  } else {
    return null;
  }
  const segs = rest.replace(/\/$/, '').split('/');
  if (segs.length < 3 || segs[1] !== 'm') return null;
  const [chatId, , msg, ...tail] = segs;
  const messageId = decoded(msg);
  if (!CHAT_ID.test(chatId) || !ITEM_ID.test(messageId || '')) return null;
  const a = attachmentOf(tail);
  if (!a) return null;
  return { chatId, url: `https://${GATEWAY_HOST}/chat/${chatId}/m/${messageId}${a[0]}` };
}

/**
 * What a launch's command line asks for (Windows and Linux hand the clicked link over as an
 * argument): the first topic or message link on it, as {chatId, url}, url being the message
 * link's (messageLink) or null for a chat; or null.
 */
export function argvTopic(argv) {
  for (const arg of argv || []) {
    if (typeof arg !== 'string') continue;
    const msg = messageLink(arg);
    if (msg) return msg;
    const id = topicChatId(arg);
    if (id) return { chatId: id, url: null };
  }
  return null;
}

/**
 * A download the app saves: one from the gateway (a file the agent sent, or any other gateway
 * URL its page downloads), or a blob: the gateway page made. Anything else is cancelled.
 */
export function isGatewayDownload(raw) {
  const kind = classify(raw);
  if (kind === 'download' || kind === 'gateway') return true;
  let u;
  try { u = new URL(raw); } catch { return false; }
  return u.protocol === 'blob:' && classify(u.origin) === 'gateway';
}
