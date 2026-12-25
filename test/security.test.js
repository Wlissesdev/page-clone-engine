import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp, isObviouslyPrivateUrl } from '../src/security.js';

test('blocks private and special IPv4 ranges', () => {
  for (const ip of ['0.1.2.3','10.0.0.1','127.0.0.1','169.254.10.10','172.16.0.1','192.168.1.1','198.18.0.1','224.0.0.1','255.255.255.255']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
});

test('blocks private, mapped and reserved IPv6 addresses', () => {
  for (const ip of ['::','::1','fc00::1','fd00::1','fe80::1','2001:db8::1','::ffff:192.168.1.1','::ffff:7f00:1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  assert.equal(isPrivateIp('2001:4860:4860::8888'), false);
});

test('blocks local hostnames and non-HTTP schemes', () => {
  for (const url of ['http://localhost/','http://printer.local/','http://metadata.google.internal/','file:///etc/passwd','javascript:alert(1)','http://127.0.0.1/','http://[::1]/']) {
    assert.equal(isObviouslyPrivateUrl(url), true, url);
  }
});

test('allows syntactically public HTTP(S) addresses before DNS validation', () => {
  assert.equal(isObviouslyPrivateUrl('https://example.com/product'), false);
  assert.equal(isObviouslyPrivateUrl('https://8.8.8.8/'), false);
});
