// src/main.js itself, run against the fake Electron (fake-electron/): what it loads, what it
// lets through, where the token goes, what it notifies. No Chromium is started.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DownloadItem, fake, nativeImage, reset } from './fake-electron/index.mjs';

const START = pathToFileURL(path.resolve('src/start/index.html')).href;
const CHAT = 'https://agent-getway.f-proj.com/#/chat';
const A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const realFetch = globalThis.fetch;
const startFrame = { senderFrame: { url: START } };

/** The network main.js sees: auth.f-proj.com and the gateway are scripted, loopback is real. */
function net() {
  const n = { calls: [], chats: [], messages: {}, chatsStatus: 200, token: { access_token: 'fpu_new', expires_in: 3600 } };
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (u.hostname === '127.0.0.1') return realFetch(url, opts);
    n.calls.push({ url: u.href, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    const json = (status, body) => new Response(JSON.stringify(body), { status });
    if (u.href === 'https://auth.f-proj.com/token') return json(200, n.token);
    if (u.href === 'https://auth.f-proj.com/logout') return new Response('', { status: 204 });
    if (u.pathname === '/api/web/chats') return json(n.chatsStatus, { chats: n.chats });
    const m = /^\/api\/web\/chats\/(\w+)\/messages$/.exec(u.pathname);
    if (m) return json(200, { messages: n.messages[m[1]] || [] });
    return json(404, {});
  };
  return n;
}

const until = async (cond, what = 'condition') => {
  for (let i = 0; i < 400; i += 1) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for ${what}`);
};

let launches = 0;
async function launch(opts = {}) {
  reset({ userData: mkdtempSync(path.join(tmpdir(), 'gc-test-')), ...opts });
  await import(`../src/main.js?launch=${++launches}`);
  await until(() => fake.windows[0]?.webContents.loads.length > 0, 'first load');
  return fake.windows[0];
}
const quit = () => { fake.appEvents.emit('before-quit'); fake.appEvents.emit('will-quit'); };
const liveCookie = (value = 'fpu_old') => ({
  name: 'fproj_auth', value, domain: '.f-proj.com', expirationDate: Date.now() / 1000 + 3600,
});
const lastStatus = (win) => win.webContents.sent.filter(([c]) => c === 'getway:status').at(-1)?.[1];

test.afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });

test('signed out: the start page, a locked-down window, the UA marker and a tray', async () => {
  net();
  const win = await launch();
  assert.equal(win.webContents.url, START);
  const wp = win.opts.webPreferences;
  assert.equal(wp.contextIsolation, true);
  assert.equal(wp.sandbox, true);
  assert.equal(wp.nodeIntegration, false);
  assert.match(fake.userAgent, / AgentGetwayChat\/1$/);
  assert.equal(fake.trays.length, 1);
  assert.equal(fake.trays[0].tooltip, 'Getway Chat');

  const status = await fake.handlers['getway:status'](startFrame);
  assert.equal(status.phase, 'idle');
  assert.equal(status.version, '0.1.0');
  const gatewayFrame = { senderFrame: { url: CHAT } };
  assert.equal(await fake.handlers['getway:status'](gatewayFrame), null, 'no IPC for the gateway page');
  assert.equal(await fake.handlers['getway:sign-in'](gatewayFrame), null);
  quit();
});

test('permissions: the gateway gets the mic, clipboard and full screen; nobody gets notifications', async () => {
  net();
  await launch();
  const G = 'https://agent-getway.f-proj.com/';
  assert.equal(fake.permissionCheck(null, 'media', G), true);
  assert.equal(fake.permissionCheck(null, 'clipboard-sanitized-write', G), true);
  assert.equal(fake.permissionCheck(null, 'notifications', G), false);
  assert.equal(fake.permissionCheck(null, 'media', 'https://evil.example/'), false);
  const ask = (permission, details) => new Promise((r) => fake.permissionRequest(null, permission, r, details));
  assert.equal(await ask('media', { requestingUrl: G, mediaTypes: ['audio'] }), true);
  assert.equal(await ask('media', { requestingUrl: G, mediaTypes: ['audio', 'video'] }), false);
  assert.equal(await ask('notifications', { requestingUrl: G }), false);
  assert.equal(await ask('geolocation', { requestingUrl: G }), false);
  assert.equal(await ask('media', { requestingUrl: 'https://evil.example/', mediaTypes: ['audio'] }), false);
  quit();
});

test('Sign in: system browser, loopback answer, /token, HttpOnly cookie, chat, watcher', async () => {
  const n = net();
  const win = await launch();
  let authorize;
  fake.onOpenExternal = async (url) => {
    authorize = new URL(url);
    const redirect = authorize.searchParams.get('redirect_uri');
    await realFetch(`${redirect}?code=c0de&state=${authorize.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => win.webContents.url === CHAT, 'the chat');

  assert.equal(authorize.origin, 'https://auth.f-proj.com');
  assert.equal(authorize.searchParams.get('client_id'), 'Getway Chat Desktop');
  assert.match(authorize.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  const tokenCall = n.calls.find((c) => c.url === 'https://auth.f-proj.com/token');
  assert.equal(JSON.parse(tokenCall.body).code, 'c0de');

  assert.equal(fake.cookies.length, 1);
  const c = fake.cookies[0];
  assert.deepEqual({ ...c, expirationDate: undefined }, {
    url: 'https://agent-getway.f-proj.com/', name: 'fproj_auth', value: 'fpu_new', domain: '.f-proj.com',
    path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: undefined,
  });
  assert.ok(Math.abs(c.expirationDate - (Date.now() / 1000 + 3600)) < 5);

  await until(() => n.calls.some((x) => x.url.endsWith('/api/web/chats')), 'the first poll');
  const pollCall = n.calls.find((x) => x.url.endsWith('/api/web/chats'));
  assert.equal(pollCall.headers.Authorization, 'Bearer fpu_new');
  quit();
});

test('a sign-in the user Denied lands back on the start page with the reason', async () => {
  net();
  const win = await launch();
  fake.onOpenExternal = async (url) => {
    const a = new URL(url);
    await realFetch(`${a.searchParams.get('redirect_uri')}?error=access_denied&state=${a.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => lastStatus(win)?.error, 'the error');
  assert.match(lastStatus(win).message, /Deny/);
  assert.equal(fake.cookies.length, 0);
  quit();
});

test('signed in at launch: straight to the chat; a reply notifies, badges and opens on click', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const n = net();
  n.chats = [{ id: A, title: 'Deploy', message_count: 2, updated_at: 't1' }];
  n.messages[A] = [{ id: 'm2', role: 'assistant', text: 'old' }];
  const win = await launch({ cookies: [liveCookie()], focused: false });
  assert.equal(win.webContents.url, CHAT);
  await until(() => n.calls.length >= 1, 'the priming poll');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.notifications.length, 0, 'priming notifies nothing');

  n.chats = [{ id: A, title: 'Deploy', message_count: 4, updated_at: 't2' }];
  n.messages[A].push({ role: 'user', text: 'q' }, { id: 'm4', role: 'assistant', text: 'new reply' });
  mock.timers.tick(30_000);
  await until(() => fake.notifications.length === 1, 'the notification');
  const note = fake.notifications[0];
  assert.deepEqual(note.opts.title, 'Deploy');
  assert.equal(note.opts.body, 'new reply');
  assert.equal(note.opts.silent, false, 'window not focused: with sound');
  assert.equal(note.shown, true);
  assert.deepEqual(fake.badge, [1]);
  assert.match(fake.trays[0].image.path, /tray-unread\.png$/);
  assert.equal(fake.trays[0].image.template, false, 'Windows/Linux: the white PNG, not a template');
  assert.equal(fake.trays[0].tooltip, 'Getway Chat: 1 unread reply');

  fake.focused = true;
  note.emit('click');
  assert.equal(win.webContents.url, `${CHAT}/${A}`);
  assert.deepEqual(fake.badge, [1, 0]);
  assert.match(fake.trays[0].image.path, /tray\.png$/);
  assert.ok(n.calls.every((c) => c.headers.Authorization === 'Bearer fpu_old'));
  quit();
});

test('macOS: the tray icon is a template image, read and unread, so the menu bar tints it', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  mock.timers.enable({ apis: ['setInterval'] });
  const n = net();
  n.chats = [{ id: A, title: 'Deploy', message_count: 2, updated_at: 't1' }];
  n.messages[A] = [{ id: 'm2', role: 'assistant', text: 'old' }];
  await launch({ cookies: [liveCookie()], focused: false });
  assert.match(fake.trays[0].image.path, /trayTemplate\.png$/);
  assert.equal(fake.trays[0].image.template, true);
  await until(() => n.calls.length >= 1, 'the priming poll');
  await new Promise((r) => setTimeout(r, 20));

  n.chats = [{ id: A, title: 'Deploy', message_count: 4, updated_at: 't2' }];
  n.messages[A].push({ role: 'user', text: 'q' }, { id: 'm4', role: 'assistant', text: 'new reply' });
  mock.timers.tick(30_000);
  await until(() => fake.notifications.length === 1, 'the notification');
  assert.match(fake.trays[0].image.path, /tray-unreadTemplate\.png$/);
  assert.equal(fake.trays[0].image.template, true);
  quit();
});

test('focusing the window on an unread chat marks it read', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const n = net();
  const win = await launch({ cookies: [liveCookie()], focused: false });
  await until(() => n.calls.length >= 1, 'the priming poll');
  await new Promise((r) => setTimeout(r, 20));
  n.chats = [{ id: A, title: 'x', message_count: 1, updated_at: 't' }];
  n.messages[A] = [{ id: 'm1', role: 'assistant', text: 'hi' }];
  mock.timers.tick(30_000);
  await until(() => fake.badge.at(-1) === 1, 'unread');
  win.loadURL(`${CHAT}/${A}`);
  assert.equal(fake.badge.at(-1), 1, 'not focused yet');
  fake.focused = true;
  win.visible = true;
  win.emit('focus');
  assert.equal(fake.badge.at(-1), 0);
  assert.equal(fake.notifications[0].closed, true);
  quit();
});

test('links: other sites open in the system browser; nothing else can be navigated to', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  const wc = win.webContents;
  assert.equal(wc.navigate('https://github.com/x'), false);
  assert.deepEqual(fake.opened, ['https://github.com/x']);
  assert.equal(wc.navigate('file:///etc/passwd'), false);
  assert.equal(wc.navigate('javascript:alert(1)'), false);
  assert.equal(fake.opened.length, 1);
  assert.equal(wc.navigate(`${CHAT}/${A}`), true);
  assert.deepEqual(wc.openHandler({ url: 'https://agent-swarm.f-proj.com/s/1' }), { action: 'deny' });
  assert.deepEqual(wc.openHandler({ url: 'file:///x' }), { action: 'deny' });
  assert.deepEqual(wc.openHandler({ url: 'https://auth.f-proj.com/logout' }), { action: 'deny' });
  assert.deepEqual(fake.opened, ['https://github.com/x', 'https://agent-swarm.f-proj.com/s/1']);
  quit();
});

const B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const tick = () => new Promise((r) => { setImmediate(r); });

test('topic links in a message switch the window to that chat; they never reach the system browser', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  const wc = win.webContents;
  // The chat renders message links target=_blank: the new-window path.
  assert.deepEqual(wc.openHandler({ url: `${CHAT}/${A}` }), { action: 'deny' });
  assert.equal(wc.url, `${CHAT}/${A}`);
  assert.deepEqual(wc.openHandler({ url: `https://agent-getway.f-proj.com/chat/${B}` }), { action: 'deny' });
  assert.equal(wc.url, `${CHAT}/${B}`);
  assert.deepEqual(wc.openHandler({ url: `getway-chat://chat/${A}` }), { action: 'deny' });
  assert.equal(wc.url, `${CHAT}/${A}`);
  // A plain link in the path form, or to getway-chat://: the chat's own route instead.
  assert.equal(wc.navigate(`https://agent-getway.f-proj.com/chat/${B}`), false);
  await tick();
  assert.equal(wc.url, `${CHAT}/${B}`);
  assert.equal(wc.navigate(`getway-chat://chat/${A}`), false);
  await tick();
  assert.equal(wc.url, `${CHAT}/${A}`);
  assert.equal(wc.navigate(`${CHAT}/${B}`), true, 'the #/chat route is the page\'s own');
  assert.deepEqual(fake.opened, []);
  assert.equal(fake.windows.length, 1);
  // Not a topic link: as before.
  assert.equal(wc.navigate('getway-chat://evil/x'), false);
  wc.openHandler({ url: 'https://agent-getway.f-proj.com/chat/nothex' });
  assert.deepEqual(fake.opened, ['https://agent-getway.f-proj.com/chat/nothex']);
  quit();
});

test('a /chat/s/<session id> link in a message loads in the window and lands on its chat; never the system browser (issue #11)', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  const wc = win.webContents;
  const sid = '9465c5da-2c67-55c6-9d0c-51a22100dc9a';
  const link = `https://agent-getway.f-proj.com/chat/s/${sid}`;
  fake.redirects[link] = `${CHAT}/${B}`; // the gateway resolves the session to its chat
  // A middle or Ctrl/Cmd/Shift click: the web chat lets it through, and it asks for a new window.
  win.visible = false;
  assert.deepEqual(wc.openHandler({ url: `${link}?from=agent` }), { action: 'deny' });
  assert.equal(win.visible, true);
  await until(() => wc.url === `${CHAT}/${B}`, 'the redirect to the chat');
  assert.ok(wc.loads.includes(`${CHAT}/${B}`));
  assert.deepEqual(fake.opened, []);
  assert.equal(fake.windows.length, 1);
  // A plain navigation to it (the guard) stays in the window as well.
  assert.equal(wc.navigate(link), true);
  assert.deepEqual(fake.opened, []);
  delete fake.redirects[link];
  // Not a session link: as before, the system browser, and the window stays where it was.
  const before = wc.url;
  const others = [
    `https://evil.example/chat/s/${sid}`,
    `http://agent-getway.f-proj.com/chat/s/${sid}`,
    `https://user:pw@agent-getway.f-proj.com/chat/s/${sid}`,
    `https://agent-getway.f-proj.com/chat/s/${sid}/more`,
    'https://agent-getway.f-proj.com/chat/s/not-a-session',
  ];
  for (const u of others) assert.deepEqual(wc.openHandler({ url: u }), { action: 'deny' }, u);
  await tick();
  assert.deepEqual(fake.opened, others);
  assert.equal(wc.url, before);
  quit();
});

test('signed out, a /chat/s/ new-window request loads nothing and opens no browser', async () => {
  net();
  const win = await launch();
  const wc = win.webContents;
  const loads = wc.loads.length;
  assert.deepEqual(wc.openHandler({ url: 'https://agent-getway.f-proj.com/chat/s/9465c5da-2c67-55c6-9d0c-51a22100dc9a' }), { action: 'deny' });
  await tick();
  assert.equal(wc.loads.length, loads);
  assert.deepEqual(fake.opened, []);
  quit();
});

test('a topic link clicked outside the app brings the window up on that chat', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  assert.deepEqual(fake.protocolClients, [['getway-chat']], 'the scheme is registered at launch');
  const wc = win.webContents;
  // Windows and Linux: the OS launches the app again with the link; the lock sends it here.
  win.visible = false;
  fake.appEvents.emit('second-instance', {}, ['/opt/Getway Chat/getway-chat', `getway-chat://chat/${A}`], '/');
  assert.equal(win.visible, true);
  assert.equal(wc.url, `${CHAT}/${A}`);
  // macOS: open-url.
  win.visible = false;
  let prevented = false;
  fake.appEvents.emit('open-url', { preventDefault: () => { prevented = true; } }, `getway-chat://chat/${B}`);
  assert.equal(prevented, true);
  assert.equal(win.visible, true);
  assert.equal(wc.url, `${CHAT}/${B}`);
  // No link, or not a topic link: the window comes back as it was.
  win.visible = false;
  fake.appEvents.emit('second-instance', {}, ['/opt/Getway Chat/getway-chat'], '/');
  fake.appEvents.emit('open-url', { preventDefault() {} }, 'getway-chat://evil/x');
  assert.equal(win.visible, true);
  assert.equal(wc.url, `${CHAT}/${B}`);
  assert.deepEqual(fake.opened, []);
  quit();
});

test('a launch by a topic link opens on that chat', async (t) => {
  const argv = process.argv;
  t.after(() => { process.argv = argv; });
  process.argv = [...argv, `getway-chat://chat/${A}`];
  net();
  const win = await launch({ cookies: [liveCookie()] });
  assert.equal(win.webContents.url, `${CHAT}/${A}`);
  quit();
});

test('signed out, a topic link shows Sign in, and the chat opens after it; a later reopen does not', async () => {
  net();
  const win = await launch();
  win.visible = false;
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${A}`);
  assert.equal(win.visible, true);
  assert.equal(win.webContents.url, START);
  fake.onOpenExternal = async (url) => {
    const a = new URL(url);
    await realFetch(`${a.searchParams.get('redirect_uri')}?code=c0de&state=${a.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => win.webContents.url === `${CHAT}/${A}`, 'the linked chat');
  // On screen: done with it. Try again after an outage opens the chat list, not that chat again.
  win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', CHAT, true);
  await fake.handlers['getway:retry'](startFrame);
  assert.equal(win.webContents.url, CHAT);
  quit();
});

test('a topic link whose load finds the session ended opens the chat after signing in again', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  fake.redirects[`${CHAT}/${A}`] = 'https://auth.f-proj.com/login?rd=x';
  fake.appEvents.emit('open-url', { preventDefault() {} }, `https://agent-getway.f-proj.com/chat/${A}`);
  await until(() => win.webContents.url === START, 'the start page');
  assert.equal(fake.cookies.length, 0);
  delete fake.redirects[`${CHAT}/${A}`];
  fake.onOpenExternal = async (url) => {
    const a = new URL(url);
    await realFetch(`${a.searchParams.get('redirect_uri')}?code=c0de&state=${a.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => win.webContents.url === `${CHAT}/${A}`, 'the linked chat');
  quit();
});

test('Sign out forgets a topic link still waiting', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  fake.redirects[`${CHAT}/${A}`] = 'https://auth.f-proj.com/logout?rd=x';
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${A}`);
  await until(() => lastStatus(win)?.message === 'You signed out.', 'signed out');
  delete fake.redirects[`${CHAT}/${A}`];
  fake.onOpenExternal = async (url) => {
    const a = new URL(url);
    await realFetch(`${a.searchParams.get('redirect_uri')}?code=c0de&state=${a.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => win.webContents.url === CHAT, 'the chat list');
  quit();
});

const M = '65f0c1d2e3f4a5b6c7d8e9f0';
const GW = 'https://agent-getway.f-proj.com';

test('a message or attachment link (agent-getway#316) loads its gateway link, from outside the app and from a chat', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  const wc = win.webContents;
  // Windows and Linux: the link on the command line of a second launch.
  win.visible = false;
  fake.appEvents.emit('second-instance', {}, ['GetwayChat.exe', `${GW}/chat/${A}/m/${M}/image/1`], '/');
  assert.equal(win.visible, true);
  assert.equal(wc.url, `${GW}/chat/${A}/m/${M}/image/1`, 'the path itself: the gateway 302s it to the route');
  // macOS: getway-chat:// through open-url, as the same gateway link.
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${B}/m/${M}/voice`);
  assert.equal(wc.url, `${GW}/chat/${B}/m/${M}/voice`);
  // A target=_blank or middle click in a chat: the path form, and the opened route with its query.
  assert.deepEqual(wc.openHandler({ url: `${GW}/chat/${A}/m/${M}/file/${M}?x=1` }), { action: 'deny' });
  assert.equal(wc.url, `${GW}/chat/${A}/m/${M}/file/${M}`, 'rebuilt from its checked parts, no query');
  assert.deepEqual(wc.openHandler({ url: `${GW}/#/chat/${B}?m=${M}&a=image%3A0` }), { action: 'deny' });
  assert.equal(wc.url, `${GW}/#/chat/${B}?m=${M}&a=image%3A0`, 'the route keeps ?m=&a=');
  // A plain click on a getway-chat:// message link: the gateway link loads instead.
  assert.equal(wc.navigate(`getway-chat://chat/${A}/m/${M}`), false);
  await tick();
  assert.equal(wc.url, `${GW}/chat/${A}/m/${M}`);
  // A plain click on the gateway's own message link loads as it is (the server answers it).
  assert.equal(wc.navigate(`${GW}/chat/${B}/m/${M}/voice`), true);
  assert.equal(wc.url, `${GW}/chat/${B}/m/${M}/voice`);
  // Anything else under /chat/ is not a message link: it is the gateway's (system browser, as before).
  wc.openHandler({ url: `${GW}/chat/${A}/m/${M}/bogus` });
  assert.deepEqual(fake.opened, [`${GW}/chat/${A}/m/${M}/bogus`]);
  quit();
});

test('a launch by a message link opens on that message', async (t) => {
  const argv = process.argv;
  t.after(() => { process.argv = argv; });
  process.argv = [...argv, `${GW}/#/chat/${A}?m=${M}&a=voice`];
  net();
  const win = await launch({ cookies: [liveCookie()] });
  assert.equal(win.webContents.url, `${GW}/#/chat/${A}?m=${M}&a=voice`);
  quit();
});

test('signed out, a message link opens on its message after Sign in; on screen, it is done with', async () => {
  net();
  const win = await launch();
  const link = `${GW}/chat/${A}/m/${M}/image/2`;
  fake.redirects[link] = `${GW}/#/chat/${A}?m=${M}&a=image%3A2`; // the gateway's 302
  const started = [];
  win.webContents.on('did-start-navigation', (d) => started.push(d.url));
  fake.appEvents.emit('second-instance', {}, ['getway-chat', `getway-chat://chat/${A}/m/${M}/image/2`], '/');
  assert.equal(win.webContents.url, START);
  fake.onOpenExternal = async (url) => {
    const a = new URL(url);
    await realFetch(`${a.searchParams.get('redirect_uri')}?code=c0de&state=${a.searchParams.get('state')}`);
  };
  await fake.handlers['getway:sign-in'](startFrame);
  await until(() => win.webContents.url === `${GW}/#/chat/${A}?m=${M}&a=image%3A2`, 'the linked message');
  assert.ok(started.includes(link), 'loaded as the gateway link');
  // Landed: Try again after an outage opens the chat list, not that message again.
  win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', CHAT, true);
  await fake.handlers['getway:retry'](startFrame);
  assert.equal(win.webContents.url, CHAT);
  // A message link the gateway answers with its 404 page (no such chat) is done with as well.
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${B}/m/${M}`);
  assert.equal(win.webContents.url, `${GW}/chat/${B}/m/${M}`);
  win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', CHAT, true);
  await fake.handlers['getway:retry'](startFrame);
  assert.equal(win.webContents.url, CHAT);
  // A chat link after a message link opens the chat, not the message.
  fake.hang.add(`${GW}/chat/${A}/m/${M}`);
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${A}/m/${M}`);
  fake.appEvents.emit('open-url', { preventDefault() {} }, `getway-chat://chat/${B}`);
  await until(() => win.webContents.url === `${CHAT}/${B}`, 'the chat');
  quit();
});

test('a file the agent sent downloads in the app, with its session; the chat stays; other links unchanged', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  const wc = win.webContents;
  const FILE = `https://agent-getway.f-proj.com/api/web/chats/${A}/files/f1`;
  const before = wc.url;
  // target=_blank or a middle click on the card: a download, not the system browser.
  assert.deepEqual(wc.openHandler({ url: FILE }), { action: 'deny' });
  // A plain link to the file: a download, and the window keeps the chat.
  assert.equal(wc.navigate(FILE), false);
  assert.equal(wc.url, before);
  assert.deepEqual(fake.downloads, [FILE, FILE]);
  assert.deepEqual(fake.opened, []);
  // The gateway's other new-window links and other sites still go to the system browser.
  wc.openHandler({ url: 'https://agent-getway.f-proj.com/#/chat' });
  wc.openHandler({ url: 'https://github.com/x' });
  assert.deepEqual(fake.opened, ['https://agent-getway.f-proj.com/#/chat', 'https://github.com/x']);
  assert.deepEqual(fake.downloads, [FILE, FILE]);
  quit();
});

test('downloads: a Save dialog in Downloads; "Downloaded" shows it in its folder; only the gateway\'s', async () => {
  net();
  await launch({ cookies: [liveCookie()] });
  const start = (url, name, savePath) => {
    const item = new DownloadItem(url, name, savePath);
    fake.sessionEvents.emit('will-download', {}, item, fake.windows[0].webContents);
    return item;
  };
  const pdf = start(`https://agent-getway.f-proj.com/api/web/chats/${A}/files/f1`, 'report.pdf', '/home/me/Desktop/q3.pdf');
  assert.equal(pdf.cancelled, false);
  assert.deepEqual(pdf.dialog, { title: 'Save report.pdf', defaultPath: path.join('/home/me/Downloads', 'report.pdf') });
  assert.equal(fake.notifications.length, 0, 'nothing until it is saved');
  pdf.finish('completed');
  const [done] = fake.notifications;
  assert.equal(done.opts.title, 'Downloaded');
  assert.equal(done.opts.body, 'q3.pdf is saved. Click to show it in its folder.', 'the name the user saved it under');
  assert.equal(done.shown, true);
  done.emit('click');
  assert.deepEqual(fake.shownInFolder, ['/home/me/Desktop/q3.pdf']);

  start('blob:https://agent-getway.f-proj.com/1', 'notes.txt').finish('cancelled'); // the dialog closed
  assert.equal(fake.notifications.length, 1, 'a closed Save dialog says nothing');
  start(`https://agent-getway.f-proj.com/api/web/chats/${A}/files/f2`, 'big.zip').finish('interrupted');
  assert.equal(fake.notifications[1].opts.title, 'Download failed');
  assert.equal(fake.notifications[1].opts.body, 'big.zip could not be saved.');
  fake.notifications[1].emit('click');
  assert.deepEqual(fake.shownInFolder, ['/home/me/Desktop/q3.pdf']);

  for (const url of ['https://evil.example/x.exe', 'data:application/octet-stream,x', 'blob:https://evil.example/1']) {
    const item = start(url, 'x.exe');
    assert.equal(item.cancelled, true, url);
    assert.equal(item.dialog, null, url);
  }
  assert.equal(fake.notifications.length, 2);
  quit();
});

test('the gateway\'s Sign out revokes this app\'s token and shows Sign in', async () => {
  const n = net();
  const win = await launch({ cookies: [liveCookie('fpu_old')] });
  assert.equal(win.webContents.navigate('https://auth.f-proj.com/logout?rd=x'), false);
  await until(() => win.webContents.url === START, 'the start page');
  const out = n.calls.find((c) => c.url === 'https://auth.f-proj.com/logout');
  assert.equal(out.method, 'POST');
  assert.equal(out.headers.Authorization, 'Bearer fpu_old');
  assert.equal(fake.cookies.length, 0);
  assert.equal(lastStatus(win).message, 'You signed out.');
  quit();
});

test('a session that ended (redirect to /login, or a 401 to the watcher) forgets the token, no revoke', async () => {
  let n = net();
  let win = await launch({ cookies: [liveCookie()] });
  assert.equal(win.webContents.navigate('https://auth.f-proj.com/login?rd=x', 'will-redirect'), false);
  await until(() => win.webContents.url === START, 'the start page');
  assert.equal(fake.cookies.length, 0);
  assert.equal(n.calls.some((c) => c.url.endsWith('/logout')), false);
  assert.match(lastStatus(win).message, /ended/);
  quit();

  n = net();
  n.chatsStatus = 401;
  win = await launch({ cookies: [liveCookie()] });
  await until(() => win.webContents.url === START, 'the start page after a 401');
  assert.equal(fake.cookies.length, 0);
  quit();
});

test('a refused start-page load (Electron ERR_FAILED) is retried, so a session that ended still lands on Sign in', async () => {
  net();
  const win = await launch({ cookies: [liveCookie()] });
  fake.refuseNextLoad = true;
  assert.equal(win.webContents.navigate('https://auth.f-proj.com/login?rd=x', 'will-redirect'), false);
  await until(() => win.webContents.url === START, 'the start page after the retry');
  assert.equal(fake.refuseNextLoad, false, 'the first load was the refused one');
  quit();
});

/** The app in CI's smoke mode (GETWAY_CHAT_SMOKE): runs until it exits, returns its report. */
async function smokeRun({ ms, retryMs, media, clipboardMs, setup = () => {} } = {}) {
  const report = path.join(mkdtempSync(path.join(tmpdir(), 'gc-smoke-')), 'report.json');
  process.env.GETWAY_CHAT_SMOKE = report;
  if (media) process.env.GETWAY_CHAT_SMOKE_MEDIA = media;
  if (ms) process.env.GETWAY_CHAT_SMOKE_MS = String(ms);
  if (retryMs) process.env.GETWAY_CHAT_SMOKE_RETRY_MS = String(retryMs);
  if (clipboardMs) process.env.GETWAY_CHAT_SMOKE_CLIPBOARD_MS = String(clipboardMs);
  process.env.GETWAY_CHAT_SMOKE_BACKOFF_MS = '1';
  try {
    reset({ userData: mkdtempSync(path.join(tmpdir(), 'gc-test-')) });
    setup();
    await import(`../src/main.js?launch=${++launches}`);
    await until(() => fake.exited !== null, 'the smoke to exit');
  } finally {
    delete process.env.GETWAY_CHAT_SMOKE;
    delete process.env.GETWAY_CHAT_SMOKE_MS;
    delete process.env.GETWAY_CHAT_SMOKE_RETRY_MS;
    delete process.env.GETWAY_CHAT_SMOKE_BACKOFF_MS;
    delete process.env.GETWAY_CHAT_SMOKE_MEDIA;
    delete process.env.GETWAY_CHAT_SMOKE_CLIPBOARD_MS;
  }
  return { code: fake.exited, report: JSON.parse(readFileSync(report, 'utf8')) };
}

test('smoke: a signed-out gateway visit is redirected to /login, cancelled, and comes back to the start page', async () => {
  net();
  const { code, report } = await smokeRun({ setup: () => {
    fake.redirects['https://agent-getway.f-proj.com/'] = 'https://auth.f-proj.com/login?rd=https%3A%2F%2Fagent-getway.f-proj.com%2F';
  } });
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.ok, true);
  assert.equal(report.step, 'done');
  assert.equal(report.guard, 'expired');
  assert.deepEqual(fake.protocolClients, [], 'the smoke never registers getway-chat:// on a CI machine');
  assert.deepEqual(report.probe.answer, '302 https://auth.f-proj.com/login');
  assert.deepEqual(report.tray_icons.map((i) => [i.empty, i.size.width, i.scales, i.template]),
    [[false, 16, [1, 1.5, 2], false], [false, 16, [1, 1.5, 2], false]], 'the white tray PNGs, 16 px, @1.5x, @2x');
  const steps = report.trace.map((t) => t.replace(/^\d+ms /, ''));
  assert.deepEqual(steps, [
    'did-start-navigation https://agent-getway.f-proj.com/',
    'will-redirect https://auth.f-proj.com/login',
    'guard expired',
    'did-stop-loading',
    'endSession expired',
    'cookie cleared',
    'loadFile start',
    'did-finish-load file:…/index.html', // the smoke reports here, before the load's promise settles
  ]);
  assert.equal(fake.windows[0].webContents.loads.includes('https://auth.f-proj.com/login?rd=https%3A%2F%2Fagent-getway.f-proj.com%2F'), false,
    'auth.f-proj.com never loads in the window');
});

const REDIRECT_TO_LOGIN = () => {
  fake.redirects['https://agent-getway.f-proj.com/'] = 'https://auth.f-proj.com/login?rd=https%3A%2F%2Fagent-getway.f-proj.com%2F';
};

test('smoke: ci/media is served to the window as the gateway serves it, and the page\'s verdict is reported', async () => {
  net();
  const served = {};
  const { code, report } = await smokeRun({ media: path.resolve('ci/media'), setup: () => {
    REDIRECT_TO_LOGIN();
    fake.pageScript = async (js, url) => {
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
      assert.match(js, /querySelector\('img'\)/);
      const page = await realFetch(url);
      served.page = await page.text();
      for (const name of ['sample.png', 'sample.mp4', 'sample.webm', 'nope.txt', '..%2Fsmoke.sh']) {
        const r = await realFetch(new URL(name, url));
        served[name] = { status: r.status, type: r.headers.get('content-type'), nosniff: r.headers.get('x-content-type-options'),
          csp: r.headers.get('content-security-policy'), bytes: (await r.arrayBuffer()).byteLength };
      }
      return { ok: true, image: { ok: true, width: 64, height: 64 }, mp4: { ok: true }, webm: { ok: true } };
    };
  } });
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.ok, true);
  assert.deepEqual(report.media.image, { ok: true, width: 64, height: 64 });
  assert.match(served.page, /<img src="sample.png"/);
  assert.match(served.page, /<video id="mp4" src="sample.mp4" muted/);
  assert.match(served.page, /<video id="webm" src="sample.webm" muted/);
  for (const [name, type] of [['sample.png', 'image/png'], ['sample.mp4', 'video/mp4'], ['sample.webm', 'video/webm']]) {
    assert.deepEqual(served[name], { status: 200, type, nosniff: 'nosniff', csp: "default-src 'none'; sandbox",
      bytes: readFileSync(path.resolve('ci/media', name)).length }, name);
  }
  assert.equal(served['nope.txt'].status, 404);
  assert.equal(served['..%2Fsmoke.sh'].status, 404);
  assert.equal(report.guard, 'expired', 'the gateway guard still runs after the media step');
});

test('smoke: "Copy link" in a gateway page reaches the OS clipboard, then the window is back on the start page', async () => {
  net();
  const seen = {};
  const { code, report } = await smokeRun({ setup: () => {
    REDIRECT_TO_LOGIN();
    fake.copyScript = async (value, url, gesture) => {
      // The page this session serves at the gateway origin; every other https request passes through.
      const handler = fake.protocolHandlers.https;
      const page = await handler({ url });
      seen.page = { status: page.status, type: page.headers.get('content-type'), body: await page.text() };
      seen.passed = await handler({ url: 'https://agent-getway.f-proj.com/' });
      Object.assign(seen, { url, gesture, permission: fake.permissionCheck(null, 'clipboard-sanitized-write', url),
        focused: fake.windows[0].webContents.focused });
      fake.clipboard = value;
      return { focused: true, api: 'clipboard.writeText' };
    };
  } });
  assert.equal(code, 0, JSON.stringify(report));
  const link = 'https://agent-getway.f-proj.com/chat/0123456789abcdef01234567/m/65f0c1d2e3f4a5b6c7d8e9f0/image/0';
  assert.deepEqual(report.clipboard, { ok: true, link, focused: true, api: 'clipboard.writeText', pasted: link, reads: 1 });
  assert.equal(seen.url, 'https://agent-getway.f-proj.com/__getway-chat-smoke/copy-link');
  assert.equal(seen.gesture, true, 'as a click would');
  assert.equal(seen.focused, true);
  assert.equal(seen.permission, true, 'guardPermissions lets the gateway origin write the clipboard');
  assert.deepEqual(seen.page, { status: 200, type: 'text/html', body: '<!doctype html><title>copy link</title><button>Copy link</button>' });
  assert.equal(seen.passed.status, 204);
  assert.deepEqual(fake.netFetches.map(([u, o]) => [u, o]), [['https://agent-getway.f-proj.com/', { bypassCustomProtocolHandlers: true }]]);
  assert.deepEqual(fake.protocolHandlers, {}, 'https is the network again before the gateway step');
  const loads = fake.windows[0].webContents.loads;
  const copyAt = loads.indexOf(seen.url);
  assert.ok(copyAt > 0 && loads[copyAt + 1].startsWith('file:'), loads.join('\n'));
  assert.equal(report.guard, 'expired');
});

test('smoke: a copy that never reaches the clipboard fails the smoke and says how it tried', async () => {
  net();
  const verdict = { focused: false, api: null, writeText_error: 'NotAllowedError: Document is not focused.',
    execCommand_error: 'x' };
  const { code, report } = await smokeRun({ setup: () => {
    REDIRECT_TO_LOGIN();
    fake.copyScript = async () => verdict;
  } });
  assert.equal(code, 1);
  assert.equal(report.ok, false);
  assert.deepEqual({ ...report.clipboard, link: undefined }, { ...verdict, ok: false, link: undefined, pasted: '', reads: 1 },
    'a copy the page says failed is read once, not waited for');
});

test('smoke: a copy that reaches the OS clipboard after writeText resolved still passes (macOS CI)', async () => {
  net();
  const t0 = Date.now();
  const { code, report } = await smokeRun({ setup: () => {
    REDIRECT_TO_LOGIN();
    fake.copyScript = async (value) => {
      // The renderer's promise resolves first; the browser process commits the text later.
      setTimeout(() => { fake.clipboard = value; }, 350);
      return { focused: true, api: 'clipboard.writeText' };
    };
  } });
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.clipboard.ok, true);
  assert.equal(report.clipboard.pasted, report.clipboard.link);
  assert.ok(report.clipboard.reads > 1, JSON.stringify(report.clipboard));
  assert.ok(Date.now() - t0 >= 350);
});

test('smoke: a copy the page says it made that never shows on the OS clipboard fails after the wait', async () => {
  net();
  const t0 = Date.now();
  const { code, report } = await smokeRun({ clipboardMs: 400, setup: () => {
    REDIRECT_TO_LOGIN();
    fake.copyScript = async () => ({ focused: true, api: 'clipboard.writeText' });
  } });
  assert.equal(code, 1);
  assert.equal(report.clipboard.ok, false);
  assert.equal(report.clipboard.pasted, '');
  assert.ok(report.clipboard.reads > 1, JSON.stringify(report.clipboard));
  assert.ok(Date.now() - t0 >= 400, 'it waited SMOKE_CLIPBOARD_MS');
  assert.equal(report.guard, 'expired', 'the gateway step still runs');
});

test('smoke: a video that does not play fails the smoke and says why', async () => {
  net();
  const verdict = { ok: false, image: { ok: true }, mp4: { ok: false, error: 'media error 4 DEMUXER_ERROR_NO_SUPPORTED_STREAMS' }, webm: { ok: true } };
  const { code, report } = await smokeRun({ media: path.resolve('ci/media'), setup: () => {
    REDIRECT_TO_LOGIN();
    fake.pageScript = async () => verdict;
  } });
  assert.equal(code, 1);
  assert.equal(report.ok, false);
  assert.deepEqual(report.media, verdict);
});

test('smoke: when time runs out the report names the step, the URL, lastGuard, the trace and the probe', async () => {
  net();
  const { code, report } = await smokeRun({ ms: 300, setup: () => {
    fake.hang.add('https://agent-getway.f-proj.com/');
    fake.netAnswer = { error: 'net::ERR_CONNECTION_TIMED_OUT' };
  } });
  assert.equal(code, 1);
  assert.equal(report.ok, false);
  assert.equal(report.step, 'gateway guard');
  assert.equal(report.timeout_ms, 300);
  assert.equal(report.lastGuard, null);
  assert.equal(report.url, 'file:…/index.html');
  assert.equal(report.loading, true);
  assert.deepEqual(report.trace.map((t) => t.replace(/^\d+ms /, '')), ['did-start-navigation https://agent-getway.f-proj.com/']);
  assert.match(report.probe.answer, /^error net::ERR_CONNECTION_TIMED_OUT$/);
});

test('smoke: the gateway page loading instead of redirecting fails the smoke and says so', async () => {
  net();
  const { code, report } = await smokeRun({ ms: 300, setup: () => {
    fake.redirects['https://agent-getway.f-proj.com/'] = 'https://agent-getway.f-proj.com/#/chat';
  } });
  assert.equal(code, 1);
  assert.equal(report.lastGuard, null);
  assert.equal(report.url, 'https://agent-getway.f-proj.com/');
  assert.ok(report.trace.some((t) => t.endsWith('did-redirect-navigation https://agent-getway.f-proj.com/')));
});

test('smoke: a tray icon missing from the package fails the smoke', async (t) => {
  const load = nativeImage.createFromPath;
  t.after(() => { nativeImage.createFromPath = load; });
  nativeImage.createFromPath = (p) => load(p.replace('tray-unread', 'tray-missing'));
  net();
  const { code, report } = await smokeRun({ setup: () => {
    fake.redirects['https://agent-getway.f-proj.com/'] = 'https://auth.f-proj.com/login?rd=https%3A%2F%2Fagent-getway.f-proj.com%2F';
  } });
  assert.equal(code, 1);
  assert.equal(report.guard, 'expired', 'everything else passed');
  assert.deepEqual(report.tray_icons.map((i) => i.empty), [false, true]);
});

const G = 'https://agent-getway.f-proj.com/';
const LOGIN = 'https://auth.f-proj.com/login?rd=https%3A%2F%2Fagent-getway.f-proj.com%2F';
const DOWN = { response: { status: 503, headers: { server: 'traefik', 'content-type': 'text/plain' }, body: 'no available\n server' } };

test('smoke: a gateway answering 503 (a Recreate rollout) is tried again until it redirects, and then passes', async () => {
  net();
  let probes = 0;
  const { code, report } = await smokeRun({ setup: () => {
    fake.status[G] = 503; // the window's own load gets the ingress's 503 page
    fake.netAnswer = () => {
      if (++probes <= 2) return DOWN;
      delete fake.status[G]; // the new pod is up
      fake.redirects[G] = LOGIN;
      return { redirect: [302, LOGIN] };
    };
  } });
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.ok, true);
  assert.equal(report.step, 'done');
  assert.equal(report.guard, 'expired');
  assert.equal(report.probe.answer, '302 https://auth.f-proj.com/login');
  assert.equal(report.attempts.length, 2);
  for (const [i, a] of report.attempts.entries()) {
    assert.equal(a.n, i + 1);
    assert.equal(a.probe.answer, '503');
    assert.deepEqual(a.probe.headers, { server: 'traefik', 'content-type': 'text/plain' });
    assert.equal(a.probe.body, 'no available server');
    assert.equal(a.load, '503');
    assert.deepEqual(a.trace.map((t) => t.replace(/^\d+ms /, '')),
      ['http 503 https://agent-getway.f-proj.com/', 'did-finish-load https://agent-getway.f-proj.com/']);
  }
  assert.ok(report.trace.some((t) => t.endsWith('guard expired')), 'the passing attempt has its own trace');
  assert.ok(!report.trace.some((t) => t.includes('http 503')), 'and only its own');
});

test('smoke: a refused gateway load (network error) is tried again, even when the probe got the redirect', async () => {
  net();
  let probes = 0;
  const { code, report } = await smokeRun({ setup: () => {
    fake.redirects[G] = LOGIN;
    fake.netAnswer = () => {
      if (++probes === 1) fake.refuseNextLoad = true; // the first gateway load, which comes next
      return { redirect: [302, LOGIN] };
    };
  } });
  assert.equal(code, 0, JSON.stringify(report));
  assert.equal(report.guard, 'expired');
  assert.equal(report.attempts.length, 1);
  assert.equal(report.attempts[0].probe.answer, '302 https://auth.f-proj.com/login');
  assert.equal(report.attempts[0].load, 'did-fail-load -2');
});

test('smoke: a gateway still down when the retry budget ends fails at "gateway guard" with every attempt', async () => {
  net();
  const { code, report } = await smokeRun({ retryMs: 40, setup: () => {
    fake.status[G] = 503;
    fake.netAnswer = DOWN;
  } });
  assert.equal(code, 1);
  assert.equal(report.ok, false);
  assert.equal(report.step, 'gateway guard');
  assert.equal(report.guard, null);
  assert.equal(typeof report.gave_up_after_ms, 'number');
  assert.ok(report.attempts.length >= 1);
  assert.equal(report.probe.answer, '503');
  assert.equal(report.load, '503');
  assert.equal(report.timeout_ms, undefined, 'it gave up by itself, not by the timer');
});

test('smoke: a 4xx from the gateway is an answer, not an outage: no retry', async () => {
  net();
  const { code, report } = await smokeRun({ ms: 300, setup: () => {
    fake.status[G] = 403;
    fake.netAnswer = { response: { status: 403 } };
  } });
  assert.equal(code, 1);
  assert.deepEqual(report.attempts, []);
  assert.equal(report.probe.answer, '403');
  assert.equal(report.timeout_ms, 300);
});

test('an expired cookie is not a sign-in; offline shows Try again, which reopens the chat', async () => {
  net();
  let win = await launch({ cookies: [{ ...liveCookie(), expirationDate: Date.now() / 1000 + 30 }] });
  assert.equal(win.webContents.url, START);
  quit();

  net();
  win = await launch({ cookies: [liveCookie()] });
  win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', CHAT, true);
  assert.equal(win.webContents.url, START);
  assert.equal(lastStatus(win).phase, 'offline');
  await fake.handlers['getway:retry'](startFrame);
  assert.equal(win.webContents.url, CHAT);
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', CHAT, true);
  assert.equal(win.webContents.url, CHAT, 'our own guard aborting a load is not offline');
  quit();
});

test('closing hides the window and saves its bounds; quitting really closes', async () => {
  net();
  const win = await launch();
  win.visible = true;
  let prevented = false;
  win.emit('close', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(win.visible, false);
  const saved = JSON.parse(readFileSync(path.join(fake.userData, 'window.json'), 'utf8'));
  assert.deepEqual(saved, { x: 10, y: 20, width: 1100, height: 800, maximized: false });
  quit();
  prevented = false;
  win.emit('close', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
});

test('the saved bounds come back at the next launch', async () => {
  net();
  reset({ userData: mkdtempSync(path.join(tmpdir(), 'gc-test-')) });
  const dir = fake.userData;
  const { writeJson } = await import('../src/store.js');
  writeJson(path.join(dir, 'window.json'), { x: 300, y: 200, width: 900, height: 650, maximized: true });
  await import(`../src/main.js?launch=${++launches}`);
  await until(() => fake.windows[0]?.webContents.loads.length > 0, 'first load');
  const win = fake.windows[0];
  assert.deepEqual([win.opts.x, win.opts.y, win.opts.width, win.opts.height], [300, 200, 900, 650]);
  assert.equal(win.maximized, true);
  quit();
});
