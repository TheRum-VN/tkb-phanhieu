import { execFileSync } from 'node:child_process';
const env={...process.env,TKB_TEST_URL:process.env.TKB_TEST_URL||'http://127.0.0.1:8799'};
for(const file of ['tests/cloudflare/ui-setup.mjs','tests/ui_acceptance.cjs','tests/permissions_ui.cjs'])execFileSync(process.execPath,[file],{env,stdio:'inherit'});
