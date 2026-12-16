'use strict';
// M6e observability qualification: prove the remote portal and the MCP tool
// transport emit correlation-spanned, metadata-only events into the diagnostic
// journal. The Portal is driven through its real production wiring
// (registerAvailability); the MCP client is driven through its real JSON-RPC
// transport against a minimal tool service. Both use the exact
// componentLogs.instrument(instance, root, category) call the app applies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const componentLogs = require('../src/observability/components.cjs');
const { journal } = require('../src/observability/journal.cjs');
const { MCP } = require('../src/mcp.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-obs-qual-'));
const evidence = {
  schema: 'inferint.observability-qualification/1',
  platform: process.platform,
  date: new Date().toISOString(),
  checks: [],
};
const record = (name, fn) =>
  fn().then(
    () => {
      evidence.checks.push({ name, status: 'passed' });
      console.log('PASS', name);
    },
    (error) => {
      evidence.checks.push({
        name,
        status: 'failed',
        error: String((error && error.message) || error),
      });
      console.log('FAIL', name, String((error && error.message) || error));
      throw error;
    },
  );
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eventsFor = (category) =>
  journal(root)
    .events({ limit: 200 })
    .filter((e) => e.detail && e.detail.category === category);

// A minimal JSON-RPC tool service so MCP exercises its real stdio transport.
const server = path.join(root, 'fake-tool-service.cjs');
fs.writeFileSync(
  server,
  `const NL=String.fromCharCode(10);let buf='';process.stdin.setEncoding('utf8');
function send(id,result){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:id,result:result})+NL);}
process.stdin.on('data',function(d){buf+=d;let p;while((p=buf.indexOf(NL))>=0){const line=buf.slice(0,p);buf=buf.slice(p+1);let m;try{m=JSON.parse(line);}catch(e){continue;}
if(m.id===undefined||m.id===null)continue;
if(m.method==='initialize')send(m.id,{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'fake-tool-service',version:'1.0.0'}});
else if(m.method==='tools/list')send(m.id,{tools:[{name:'echo',description:'Echo'},{name:'broken',description:'Fails'}]});
else if(m.method==='tools/call'){const name=m.params&&m.params.name;if(name==='broken')send(m.id,{content:[{type:'text',text:'the tool could not complete'}],isError:true});else send(m.id,{content:[{type:'text',text:'ok '+JSON.stringify((m.params&&m.params.arguments)||{})}]});}
else send(m.id,{});}});
`,
);

let mcpClient = null;
(async () => {
  try {
    await record(
      'mcp: tools/list and tools/call emit correlation-spanned events',
      async () => {
        mcpClient = new MCP(process.execPath, [server]);
        componentLogs.instrument(mcpClient, root, 'mcp-tools');
        const list = await mcpClient.init();
        assert.ok(
          Array.isArray(list.tools) && list.tools.length >= 2,
          'tool list returned',
        );
        const out = await mcpClient.call('echo', { hello: 'world' });
        assert.match(out, /ok/, 'tool call returned text');
        await sleep(150);
        const ev = eventsFor('mcp-tools');
        assert.ok(ev.length >= 3, 'mcp-tools events present, got ' + ev.length);
        const methods = ev.map((e) => e.detail.method);
        assert.ok(methods.includes('init'), 'init span emitted');
        assert.ok(methods.includes('call'), 'call span emitted');
        assert.ok(
          ev.some((e) => e.kind === 'component.operation.completed'),
          'completed events present',
        );
        evidence.mcpEvents = ev.map((e) => ({
          kind: e.kind,
          method: e.detail.method,
          code: e.detail.code || null,
        }));
      },
    );
    await record(
      'mcp: tool failure is classified into the journal',
      async () => {
        let threw = null;
        try {
          await mcpClient.call('broken', {});
        } catch (e) {
          threw = e;
        }
        assert.ok(threw, 'tool error surfaced to caller');
        await sleep(150);
        const failed = eventsFor('mcp-tools').filter(
          (e) => e.kind === 'component.operation.failed',
        );
        assert.ok(failed.length >= 1, 'failed event present');
        assert.ok(
          failed.some((e) => e.detail.code),
          'failure classified with a code',
        );
        evidence.mcpFailureCode = failed.find((e) => e.detail.code).detail.code;
      },
    );
    await record(
      'portal: real wiring emits portal lifecycle events',
      async () => {
        const { registerAvailability } = require('../src/availability/desktop.cjs');
        const cid = crypto.randomUUID();
        const reg = registerAvailability({
          store: { root, state: { chats: [] }, save() {}, audit() {} },
          handle() {},
          dialog: { showMessageBox: async () => ({ response: 1 }) },
          window: () => null,
          emit() {},
          models: () => [{ connectionId: cid, model: 'm1', label: 'L' }],
          send: async () => {},
          stop() {},
          isBusy: () => false,
          maintenance() {},
          reviewScheduler: { status: () => ({}) },
          shell: { openExternal: async () => {} },
          tunnel: {
            inspect: async () => ({
              origin: 'https://probe.ts.net:8443',
              config: {},
            }),
            owned: () => false,
            occupied: () => false,
            enable: async () => {},
            disable: async () => {},
          },
          invoke: null,
          primary: () => null,
        });
        const portal = reg.portal;
        assert.ok(portal, 'portal constructed by real wiring');
        const plan = await portal.prepare({
          password: 'a-unique-passphrase-14',
          targets: [{ connectionId: cid, model: 'm1' }],
          origin: 'https://probe.ts.net:8443',
          port: 38999,
          access: 'text',
        });
        assert.equal(plan.schema, 'inferint.portal/1');
        portal.revoke();
        await sleep(150);
        const ev = eventsFor('remote-portal');
        assert.ok(
          ev.length >= 2,
          'remote-portal events present, got ' + ev.length,
        );
        const methods = ev.map((e) => e.detail.method);
        assert.ok(methods.includes('prepare'), 'prepare span emitted');
        assert.ok(methods.includes('revoke'), 'revoke span emitted');
        evidence.portalEvents = ev.map((e) => ({
          kind: e.kind,
          method: e.detail.method,
        }));
      },
    );
    await record('privacy: portal password never reaches the journal', async () => {
      const dump = JSON.stringify(journal(root).events({ limit: 200 }));
      assert.equal(
        dump.includes('a-unique-passphrase-14'),
        false,
        'password absent from journal',
      );
    });
    evidence.status = 'passed';
  } catch (error) {
    evidence.status = 'failed';
    evidence.error = String((error && error.stack) || error);
    throw error;
  } finally {
    try {
      if (mcpClient) mcpClient.close();
    } catch {}
    try {
      componentLogs.flush(root);
    } catch {}
    evidence.workdir = root;
    const out = path.join(
      __dirname,
      '..',
      'resources',
      'parity',
      'linux-observability-2026-12-16',
    );
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(
      path.join(out, 'result.json'),
      JSON.stringify(evidence, null, 2),
    );
    console.log(
      evidence.status === 'passed'
        ? 'OBSERVABILITY QUALIFICATION PASSED'
        : 'OBSERVABILITY QUALIFICATION FAILED',
    );
    process.exitCode = evidence.status === 'passed' ? 0 : 1;
  }
})();