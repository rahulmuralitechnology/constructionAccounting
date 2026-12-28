// SPDX-License-Identifier: Apache-2.0
// Fixtures for templates/semgrep/javascript-security.yml. Each rule has at least one
// vulnerable line (ruleid) and one clean line (ok). Run: semgrep --test.
import * as cp from 'node:child_process';
import { exec, execSync, spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import vm from 'node:vm';
import jwt from 'jsonwebtoken';

export function fixtures(input, el, token, payload) {
  // ruleid: js-eval-dynamic
  eval(input);
  // ok: js-eval-dynamic
  eval('1 + 1');

  // ruleid: js-new-function
  const f = new Function('a', input);
  // ok: js-new-function
  const g = (a) => a + 1;

  // ruleid: js-vm-dynamic-code
  vm.runInNewContext(input, {});
  // ok: js-vm-dynamic-code
  vm.runInNewContext('1 + 1', {});

  // ruleid: js-child-process-shell-injection
  cp.exec(`ls ${input}`);
  // ruleid: js-child-process-shell-injection
  execSync('rm -rf ' + input);
  // ruleid: js-child-process-shell-injection
  spawn('ls', [input], { shell: true });
  // ok: js-child-process-shell-injection
  exec('git status');
  // ok: js-child-process-shell-injection
  spawn('ls', [input]);

  // ruleid: js-dom-html-injection
  el.innerHTML = input;
  // ruleid: js-dom-html-injection
  document.write(input);
  // ok: js-dom-html-injection
  el.innerHTML = '<br>';
  // ok: js-dom-html-injection
  el.textContent = input;

  // ruleid: js-weak-hash
  crypto.createHash('md5');
  // ruleid: js-weak-hash
  crypto.createHash('sha1');
  // ok: js-weak-hash
  crypto.createHash('sha256');

  // ruleid: js-tls-verification-disabled
  const agent = { host: 'x', rejectUnauthorized: false };
  // ruleid: js-tls-verification-disabled
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  // ok: js-tls-verification-disabled
  const safe = { host: 'x', rejectUnauthorized: true };

  // ruleid: js-jwt-hardcoded-secret
  jwt.sign(payload, 'super-secret');
  // ok: js-jwt-hardcoded-secret
  jwt.sign(payload, process.env.JWT_SECRET);

  return [f, g, agent, safe, token];
}
