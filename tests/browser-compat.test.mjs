import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const compat = readFileSync(new URL('../client/browser-compat.js', import.meta.url), 'utf8');

function legacySignal(timer = setTimeout) {
 const missingStatics = {prototype: AbortSignal.prototype};
 vm.runInNewContext(compat, {AbortSignal: missingStatics, AbortController, setTimeout: timer, DOMException});
 return missingStatics;
}

test('abort compatibility keeps the native signal combiner and deadline', () => {
 const {any, timeout} = AbortSignal;
 vm.runInNewContext(compat, {AbortSignal, AbortController, setTimeout, DOMException});
 assert.equal(AbortSignal.any, any);
 assert.equal(AbortSignal.timeout, timeout);
});

test('legacy combined signal uses the first already aborted input in iterable order', () => {
 const fallback = legacySignal();
 const open = new AbortController();
 const first = new AbortController();
 const second = new AbortController();
 second.abort('second');
 first.abort('first');

 const combined = fallback.any(new Set([open.signal, first.signal, second.signal]));
 assert.equal(combined.aborted, true);
 assert.equal(combined.reason, 'first');
 assert.equal(getEventListeners(open.signal, 'abort').length, 0);
 assert.equal(fallback.any([]).aborted, false);
 assert.throws(() => fallback.any([first.signal, {}]), {name: 'TypeError'});
});

test('legacy combination removes listeners after cancellation and ignores dispatched abort events', () => {
 const fallback = legacySignal();
 const first = new AbortController();
 const second = new AbortController();
 const combined = fallback.any([first.signal, second.signal, second.signal]);
 let events = 0;
 combined.addEventListener('abort', () => events++);

 first.signal.dispatchEvent(new Event('abort'));
 assert.equal(combined.aborted, false);
 second.abort('closed');
 first.abort('later');
 assert.equal(combined.reason, 'closed');
 assert.equal(events, 1);
 for (const input of [first.signal, second.signal]) {
  assert.equal(getEventListeners(input, 'abort').length, 0);
 }
});

test('compatibility deadline also cancels the legacy combined signal', () => {
 let fire;
 const fallback = legacySignal((callback, ms) => {
  assert.equal(ms, 30000);
  fire = callback;
 });
 const lifetime = new AbortController();
 const deadline = fallback.timeout(30000);
 const combined = fallback.any([lifetime.signal, deadline]);

 assert.equal(combined.aborted, false);
 fire();
 assert.equal(combined.aborted, true);
 assert.equal(combined.reason.name, 'TimeoutError');
 assert.equal(getEventListeners(lifetime.signal, 'abort').length, 0);
});
