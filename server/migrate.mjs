import { createHash } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
export async function migrate(client,directory=new URL('../migrations/',import.meta.url)) {
  await client.execute('CREATE TABLE IF NOT EXISTS tkb_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const names=(await readdir(directory)).filter(name=>/^\d+_.+\.sql$/.test(name)).sort(),applied=[];
  for(const name of names) {
    const sql=await readFile(new URL(name,directory),'utf8'),checksum=createHash('sha256').update(sql.replaceAll('\r\n','\n')).digest('hex');
    const transaction=await client.transaction('write');
    try {
      const existing=await transaction.execute({sql:'SELECT checksum FROM tkb_migrations WHERE name=?',args:[name]});
      if(existing.rows.length) {if(existing.rows[0].checksum!==checksum)throw new Error(`Migration changed after application: ${name}`);await transaction.rollback();continue;}
      for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean)) {
        if(/^PRAGMA foreign_keys/i.test(statement))continue;
        await transaction.execute(statement);
      }
      await transaction.execute({sql:'INSERT INTO tkb_migrations(name,checksum,applied_at) VALUES(?,?,?)',args:[name,checksum,new Date().toISOString()]});
      await transaction.commit();applied.push(name);
    } catch(error) {if(!transaction.closed)await transaction.rollback();throw error;}
    finally {transaction.close();}
  }
  return applied;
}
