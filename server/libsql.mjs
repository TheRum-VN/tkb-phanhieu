// Keep the SQL contract shared with the existing D1 implementation.
export function createDatabase(client) {
  const normalize=result=>({success:true,results:result.rows.map(row=>Object.fromEntries(result.columns.map(name=>[name,row[name]]))),meta:{changes:result.rowsAffected,last_row_id:Number(result.lastInsertRowid??0)}});
  class Statement {
    constructor(sql,args=[]) {this.sql=sql;this.args=args;this.owner=client;}
    bind(...args) {return new Statement(this.sql,args);}
    async all() {return normalize(await client.execute({sql:this.sql,args:this.args}));}
    async run() {return this.all();}
    async first() {return (await this.all()).results[0]??null;}
  }
  return {
    prepare(sql) {return new Statement(sql);},
    async batch(statements) {
      if(statements.some(s=>s.owner!==client))throw new Error('Statements must use the same database.');
      // libSQL's write batch is an atomic transaction, including all CAS guards.
      return (await client.batch(statements.map(({sql,args})=>({sql,args})),'write')).map(normalize);
    }
  };
}
