import { createClient } from '@libsql/client/web';
import { migrate } from '../server/migrate.mjs';
const url=process.env.TURSO_DATABASE_URL,authToken=process.env.TURSO_AUTH_TOKEN;
if(!/^(?:libsql|https):\/\//.test(url||'')||!authToken)throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env.local before running migrations.');
const client=createClient({url,authToken});
try {const applied=await migrate(client);console.log(applied.length?`Applied migrations: ${applied.join(', ')}`:'Database is already up to date.');}
finally {client.close();}
