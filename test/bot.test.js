import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenRequest, screenApi } from '../src/bot.js';

const chrome = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-ch-ua': '"Chromium";v="131"',
};
const req = (headers, method = 'GET') => new Request('https://decks.example.com/v/x', { method, headers });

test('a normal Chrome request passes', () => assert.equal(screenRequest(req(chrome)), null));

test('a normal Safari request passes', () => {
  assert.equal(screenRequest(req({
    'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    accept: 'text/html,*/*', 'accept-language': 'en-GB',
  })), null);
});

test('scripts and headless browsers are caught', () => {
  assert.equal(screenRequest(req({ ...chrome, 'user-agent': 'curl/8.5.0' })), 'no-user-agent');
  assert.equal(screenRequest(req({ ...chrome, 'user-agent': 'python-requests/2.32.3 (compatible; scraper)' })), 'automation-user-agent');
  assert.equal(screenRequest(req({ ...chrome, 'user-agent': chrome['user-agent'].replace('Chrome', 'HeadlessChrome') })), 'automation-user-agent');
  assert.equal(screenRequest(req({ ...chrome, 'accept-language': '' })), 'no-accept-language');
  const { 'sec-fetch-mode': _, ...noFetch } = chrome;
  assert.equal(screenRequest(req(noFetch)), 'chromium-without-sec-fetch');
});

test('API calls must be same-origin and carry the client header', () => {
  const origin = 'https://decks.example.com';
  const api = { ...chrome, accept: '*/*', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', origin, 'x-vibesafe': '1' };
  assert.equal(screenApi(req(api, 'POST'), origin), null);
  assert.equal(screenApi(req({ ...api, origin: 'https://evil.example' }, 'POST'), origin), 'cross-origin');
  assert.equal(screenApi(req({ ...api, 'sec-fetch-site': 'cross-site' }, 'POST'), origin), 'cross-site');
  const { 'x-vibesafe': __, ...noHeader } = api;
  assert.equal(screenApi(req(noHeader, 'POST'), origin), 'missing-client-header');
});

test('open team access drops automation screening but keeps origin checks', () => {
  const origin = 'https://decks.example.com';
  const script = { 'user-agent': 'python-requests/2.32.3', accept: '*/*', origin, 'x-vibesafe': '1' };
  assert.equal(screenApi(req(script, 'POST'), origin), 'automation-user-agent');
  assert.equal(screenApi(req(script, 'POST'), origin, { relaxed: true }), null);
  assert.equal(screenApi(req({ ...script, origin: 'https://evil.example' }, 'POST'), origin, { relaxed: true }), 'cross-origin');
  const { 'x-vibesafe': _, ...noHeader } = script;
  assert.equal(screenApi(req(noHeader, 'POST'), origin, { relaxed: true }), 'missing-client-header');
});
