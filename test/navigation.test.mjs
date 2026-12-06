import test from 'node:test';
import assert from 'node:assert/strict';
import { argvTopic, classify, isGatewayDownload, openChatId, topicChatId, topicSessionUrl } from '../src/navigation.js';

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

test('argvTopic: the first topic link on a command line', () => {
  const id = '0123456789abcdef01234567';
  assert.equal(argvTopic(['/opt/Getway Chat/getway-chat', `getway-chat://chat/${id}`]), id);
  assert.equal(argvTopic(['GetwayChat.exe', '--allow-file-access-from-files', `https://agent-getway.f-proj.com/chat/${id}`]), id);
  assert.equal(argvTopic(['electron', '.']), null);
  assert.equal(argvTopic(undefined), null);
  assert.equal(argvTopic(['x', 42, null]), null);
});
