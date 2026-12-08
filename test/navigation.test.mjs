import test from 'node:test';
import assert from 'node:assert/strict';
import { argvTopic, classify, isGatewayDownload, messageLink, openChatId, topicChatId, topicSessionUrl } from '../src/navigation.js';

test('classify: the gateway loads, auth.f-proj.com is turned back, the rest goes out or nowhere', () => {
  assert.equal(classify('https://agent-getway.f-proj.com/#/chat'), 'gateway');
  assert.equal(classify('https://AGENT-GETWAY.f-proj.com/api/x'), 'gateway');
  assert.equal(classify('http://agent-getway.f-proj.com/'), 'external', 'plain http is not the gateway');
  assert.equal(classify('https://user:pw@agent-getway.f-proj.com/'), 'external');
  assert.equal(classify('https://auth.f-proj.com/logout?rd=x'), 'signed_out');
  assert.equal(classify('https://auth.f-proj.com/login?rd=x'), 'expired');
  assert.equal(classify('https://auth.f-proj.com/'), 'expired');
  assert.equal(classify('https://agent-swarm.f-proj.com/session/1'), 'external');
  assert.equal(classify('https://github.com/'), 'external');
  assert.equal(classify('mailto:a@b.c'), 'external');
  assert.equal(classify('https://agent-getway.f-proj.com.evil.example/'), 'external');
  for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'com.fproj.getway://chat/1', 'nonsense']) {
    assert.equal(classify(u), 'block', u);
  }
});

test('openChatId: only a 24-hex chat id on the gateway', () => {
  const id = '0123456789abcdef01234567';
  assert.equal(openChatId(`https://agent-getway.f-proj.com/#/chat/${id}`), id);
  assert.equal(openChatId(`https://agent-getway.f-proj.com/#/chat/${id}?x=1`), id);
  assert.equal(openChatId('https://agent-getway.f-proj.com/#/chat'), null);
  assert.equal(openChatId('https://agent-getway.f-proj.com/#/chat/nothex'), null);
  assert.equal(openChatId(`https://evil.example/#/chat/${id}`), null);
});

test('classify: a file the agent sent is a download in the app, never the system browser', () => {
  const file = 'https://agent-getway.f-proj.com/api/web/chats/0123456789abcdef01234567/files/f1';
  assert.equal(classify(file), 'download');
  assert.equal(classify(`${file}?x=1#y`), 'download');
  assert.equal(classify('https://AGENT-GETWAY.f-proj.com/api/web/chats/c/files/f'), 'download');
  assert.equal(classify('https://agent-getway.f-proj.com/api/web/chats/c/x/../files/f'), 'download', 'the path as the server sees it');
  for (const u of [
    'https://agent-getway.f-proj.com/api/web/chats/c/files', // the list, not a file
    'https://agent-getway.f-proj.com/api/web/chats/c/files/',
    'https://agent-getway.f-proj.com/api/web/chats/c/files/f/more',
    'https://agent-getway.f-proj.com/api/web/chats/c/messages',
    'https://agent-getway.f-proj.com/#/api/web/chats/c/files/f', // the hash is the page's route
  ]) assert.equal(classify(u), 'gateway', u);
  assert.equal(classify('http://agent-getway.f-proj.com/api/web/chats/c/files/f'), 'external', 'plain http is not the gateway');
  assert.equal(classify('https://user:pw@agent-getway.f-proj.com/api/web/chats/c/files/f'), 'external');
  assert.equal(classify('https://evil.example/api/web/chats/c/files/f'), 'external');
  assert.equal(openChatId(file), null);
});

test('isGatewayDownload: the gateway and its page\'s blobs; nothing else', () => {
  assert.equal(isGatewayDownload('https://agent-getway.f-proj.com/api/web/chats/c/files/f'), true);
  assert.equal(isGatewayDownload('https://agent-getway.f-proj.com/export.csv'), true);
  assert.equal(isGatewayDownload('blob:https://agent-getway.f-proj.com/6c1f0d6e-1d3b-4f5e-9a51-2b0b6c8e7f10'), true);
  for (const u of ['https://evil.example/x.pdf', 'blob:https://evil.example/1', 'blob:null/1', 'data:application/pdf,x',
    'http://agent-getway.f-proj.com/api/web/chats/c/files/f', 'https://auth.f-proj.com/x', 'file:///etc/passwd', 'nonsense']) {
    assert.equal(isGatewayDownload(u), false, u);
  }
});

test('topicChatId: the #/chat route, the /chat/<id> path and getway-chat://chat/<id>; nothing else', () => {
  const id = '0123456789abcdef01234567';
  for (const u of [
    `https://agent-getway.f-proj.com/#/chat/${id}`,
    `https://AGENT-GETWAY.f-proj.com/#/chat/${id}`,
    `https://agent-getway.f-proj.com/chat/${id}`,
    `https://agent-getway.f-proj.com/chat/${id}/`,
    `https://agent-getway.f-proj.com/chat/${id}?from=agent`,
    `getway-chat://chat/${id}`,
    `getway-chat://chat/${id}/`,
    `GETWAY-CHAT://chat/${id}`,
  ]) assert.equal(topicChatId(u), id, u);
  for (const u of [
    'https://agent-getway.f-proj.com/#/chat',
    'https://agent-getway.f-proj.com/chat/',
    'https://agent-getway.f-proj.com/chat/nothex',
    `https://agent-getway.f-proj.com/chat/${id}/more`,
    `https://agent-getway.f-proj.com/chat/${id}#/chat/other`,
    `https://agent-getway.f-proj.com/x/chat/${id}`,
    `https://agent-getway.f-proj.com/api/web/chats/${id}/files/f`,
    `http://agent-getway.f-proj.com/chat/${id}`,
    `https://user:pw@agent-getway.f-proj.com/chat/${id}`,
    `https://evil.example/chat/${id}`,
    `https://evil.example/#/chat/${id}`,
    `getway-chat://evil/${id}`,
    `getway-chat://chat/${id}/more`,
    `getway-chat://chat:1/${id}`,
    `getway-chat://u@chat/${id}`,
    `getway-chat:chat/${id}`,
    `com.fproj.getway://chat/${id}`,
    'nonsense',
  ]) assert.equal(topicChatId(u), null, u);
});

test('topicSessionUrl: https://agent-getway.f-proj.com/chat/s/<session id> (agent-getway#311); nothing else', () => {
  const sid = '9465c5da-2c67-55c6-9d0c-51a22100dc9a';
  const want = `https://agent-getway.f-proj.com/chat/s/${sid}`;
  for (const u of [
    want,
    `${want}/`,
    `${want}?from=agent`,
    `https://AGENT-GETWAY.f-proj.com/chat/s/${sid}`,
    `https://agent-getway.f-proj.com:443/chat/s/${sid}`,
  ]) assert.equal(topicSessionUrl(u), want, u);
  assert.equal(topicSessionUrl('https://agent-getway.f-proj.com/chat/s/DEADBEEF'), 'https://agent-getway.f-proj.com/chat/s/DEADBEEF');
  assert.equal(topicSessionUrl('https://agent-getway.f-proj.com/chat/s/%61bcdef12'), 'https://agent-getway.f-proj.com/chat/s/abcdef12');
  for (const u of [
    `http://agent-getway.f-proj.com/chat/s/${sid}`,
    `https://user:pw@agent-getway.f-proj.com/chat/s/${sid}`,
    `https://evil.example/chat/s/${sid}`,
    `https://agent-getway.f-proj.com.evil.example/chat/s/${sid}`,
    `https://agent-getway.f-proj.com/chat/s/${sid}/more`,
    `https://agent-getway.f-proj.com/chat/s/${sid}#/chat/0123456789abcdef01234567`,
    `https://agent-getway.f-proj.com/x/chat/s/${sid}`,
    'https://agent-getway.f-proj.com/chat/s/',
    'https://agent-getway.f-proj.com/chat/s/abc', // shorter than 8
    `https://agent-getway.f-proj.com/chat/s/${'a'.repeat(65)}`,
    'https://agent-getway.f-proj.com/chat/s/not-a-session',
    'https://agent-getway.f-proj.com/chat/s/abcdef12%2Fx',
    'https://agent-getway.f-proj.com/chat/s/%zz',
    'https://agent-getway.f-proj.com/chat/0123456789abcdef01234567',
    `getway-chat://chat/s/${sid}`,
    `getway-chat://s/${sid}`,
    'nonsense',
  ]) assert.equal(topicSessionUrl(u), null, u);
  // A session link names no chat id: the app never guesses one.
  assert.equal(topicChatId(want), null);
});

test('messageLink: a message and each attachment form (agent-getway#316), as the gateway path to load', () => {
  const id = '0123456789abcdef01234567';
  const msg = '65f0c1d2e3f4a5b6c7d8e9f0';
  const G = 'https://agent-getway.f-proj.com';
  const at = (tail) => ({ chatId: id, url: `${G}/chat/${id}/m/${msg}${tail}` });
  for (const [u, want] of [
    [`${G}/chat/${id}/m/${msg}`, at('')],
    [`${G}/chat/${id}/m/${msg}/`, at('')],
    [`${G}/chat/${id}/m/${msg}?from=agent`, at('')],
    [`https://AGENT-GETWAY.f-proj.com:443/chat/${id}/m/${msg}`, at('')],
    [`${G}/chat/${id}/m/${msg}/image/0`, at('/image/0')],
    [`${G}/chat/${id}/m/${msg}/image/12`, at('/image/12')],
    [`${G}/chat/${id}/m/${msg}/image/007`, at('/image/7')],
    [`${G}/chat/${id}/m/${msg}/voice`, at('/voice')],
    [`${G}/chat/${id}/m/${msg}/voice/`, at('/voice')],
    [`${G}/chat/${id}/m/${msg}/file/${msg}`, at(`/file/${msg}`)],
    [`${G}/chat/${id}/m/${msg}/file/old_File-1`, at('/file/old_File-1')],
    [`${G}/chat/${id}/m/old_Msg-1`, { chatId: id, url: `${G}/chat/${id}/m/old_Msg-1` }],
    [`${G}/chat/${id}/m/%61bc`, { chatId: id, url: `${G}/chat/${id}/m/abc` }],
    [`getway-chat://chat/${id}/m/${msg}`, at('')],
    [`getway-chat://chat/${id}/m/${msg}/image/1`, at('/image/1')],
    [`GETWAY-CHAT://chat/${id}/m/${msg}/voice`, at('/voice')],
  ]) assert.deepEqual(messageLink(u), want, u);
});

test('messageLink: the opened route keeps its ?m=&a= query, rebuilt from its checked parts', () => {
  const id = '0123456789abcdef01234567';
  const msg = '65f0c1d2e3f4a5b6c7d8e9f0';
  const R = `https://agent-getway.f-proj.com/#/chat/${id}`;
  const at = (q) => ({ chatId: id, url: `${R}?${q}` });
  for (const [u, want] of [
    [`${R}?m=${msg}`, at(`m=${msg}`)],
    [`${R}?m=${msg}&a=image%3A2`, at(`m=${msg}&a=image%3A2`)], // the server's urlencode
    [`${R}?m=${msg}&a=image:02`, at(`m=${msg}&a=image%3A2`)],
    [`${R}?m=${msg}&a=voice`, at(`m=${msg}&a=voice`)],
    [`${R}?m=${msg}&a=file:${msg}`, at(`m=${msg}&a=file%3A${msg}`)],
    [`${R}?a=voice&m=${msg}&x=1`, at(`m=${msg}&a=voice`)],
    [`https://AGENT-GETWAY.f-proj.com/#/chat/${id}?m=${msg}`, at(`m=${msg}`)],
    // An attachment the page would not open: the message still is.
    [`${R}?m=${msg}&a=video:1`, at(`m=${msg}`)],
    [`${R}?m=${msg}&a=image:x`, at(`m=${msg}`)],
    [`${R}?m=${msg}&a=file:a/b`, at(`m=${msg}`)],
    [`${R}?m=${msg}&a=image:1:2`, at(`m=${msg}`)],
  ]) assert.deepEqual(messageLink(u), want, u);
});

test('messageLink: anything else under /chat/ is not one; chat and session links stay what they were', () => {
  const id = '0123456789abcdef01234567';
  const msg = '65f0c1d2e3f4a5b6c7d8e9f0';
  const G = 'https://agent-getway.f-proj.com';
  for (const u of [
    `${G}/chat/${id}`, // a chat link (topicChatId)
    `${G}/#/chat/${id}`,
    `${G}/#/chat/${id}?x=1`,
    `${G}/chat/s/9465c5da-2c67-55c6-9d0c-51a22100dc9a`, // a session link (topicSessionUrl)
    `${G}/chat/${id}/m`,
    `${G}/chat/${id}/m/`,
    `${G}/chat/${id}/x/${msg}`,
    `${G}/chat/${id}/m/${msg}/more`,
    `${G}/chat/${id}/m/${msg}/image`,
    `${G}/chat/${id}/m/${msg}/image/x`,
    `${G}/chat/${id}/m/${msg}/image/12345`,
    `${G}/chat/${id}/m/${msg}/image/1/2`,
    `${G}/chat/${id}/m/${msg}/voice/1`,
    `${G}/chat/${id}/m/${msg}/file`,
    `${G}/chat/${id}/m/${msg}/file/a.b`,
    `${G}/chat/${id}/m/${msg}/file/${'a'.repeat(65)}`,
    `${G}/chat/${id}/m/${'a'.repeat(65)}`,
    `${G}/chat/${id}/m/a.b`,
    `${G}/chat/${id}/m/a%2Fb`,
    `${G}/chat/${id}/m/%zz`,
    `${G}/chat/NOTHEX0123456789abcdef01/m/${msg}`,
    `${G}/chat/${id}/m/${msg}#/chat/${id}`,
    `${G}/x/chat/${id}/m/${msg}`,
    `${G}/x/#/chat/${id}?m=${msg}`,
    `${G}/#/chat/${id}?m=`,
    `${G}/#/chat/${id}?m=a.b`,
    `${G}/#/chat/${id}/x?m=${msg}`,
    `${G}/#/chat/nothex?m=${msg}`,
    `http://agent-getway.f-proj.com/chat/${id}/m/${msg}`,
    `https://user:pw@agent-getway.f-proj.com/chat/${id}/m/${msg}`,
    `https://evil.example/chat/${id}/m/${msg}`,
    `https://agent-getway.f-proj.com.evil.example/chat/${id}/m/${msg}`,
    `https://evil.example/#/chat/${id}?m=${msg}`,
    `getway-chat://evil/${id}/m/${msg}`,
    `getway-chat://chat:1/${id}/m/${msg}`,
    `getway-chat://u@chat/${id}/m/${msg}`,
    `getway-chat://chat/${id}/m/${msg}/more`,
    `com.fproj.getway://chat/${id}/m/${msg}`,
    'nonsense',
  ]) assert.equal(messageLink(u), null, u);
  // A message link is not a chat link: topicChatId keeps rejecting the path forms.
  assert.equal(topicChatId(`${G}/chat/${id}/m/${msg}`), null);
  assert.equal(topicChatId(`getway-chat://chat/${id}/m/${msg}`), null);
  assert.equal(topicSessionUrl(`${G}/chat/${id}/m/${msg}`), null);
});

test('argvTopic: the first topic or message link on a command line', () => {
  const id = '0123456789abcdef01234567';
  const msg = '65f0c1d2e3f4a5b6c7d8e9f0';
  assert.deepEqual(argvTopic(['/opt/Getway Chat/getway-chat', `getway-chat://chat/${id}`]), { chatId: id, url: null });
  assert.deepEqual(argvTopic(['GetwayChat.exe', '--allow-file-access-from-files', `https://agent-getway.f-proj.com/chat/${id}`]),
    { chatId: id, url: null });
  assert.deepEqual(argvTopic(['GetwayChat.exe', `https://agent-getway.f-proj.com/chat/${id}/m/${msg}/image/1`]),
    { chatId: id, url: `https://agent-getway.f-proj.com/chat/${id}/m/${msg}/image/1` });
  assert.deepEqual(argvTopic(['x', `https://agent-getway.f-proj.com/#/chat/${id}?m=${msg}&a=voice`, `getway-chat://chat/${id}`]),
    { chatId: id, url: `https://agent-getway.f-proj.com/#/chat/${id}?m=${msg}&a=voice` });
  assert.deepEqual(argvTopic(['x', `https://agent-getway.f-proj.com/chat/${id}/m/${msg}/bogus`]), null);
  assert.equal(argvTopic(['electron', '.']), null);
  assert.equal(argvTopic(undefined), null);
  assert.equal(argvTopic(['x', 42, null]), null);
});
