import test from 'node:test';
import assert from 'node:assert/strict';
import {postgresSQL} from '../server/database.mjs';
import {pgSchema} from '../server/schema.mjs';
test('PostgreSQL: parâmetros, JSON, data, conflito e schema privado',()=>{
 assert.equal(postgresSQL('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)'),'INSERT INTO config(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING');
 assert.match(postgresSQL("SELECT COUNT(*) FROM orders WHERE json_extract(payload,'$.coupon')=?"),/payload::jsonb->>'coupon'/);
 assert.match(postgresSQL("date(created,'-3 hours')"),/America\/Sao_Paulo/);
 assert.match(postgresSQL('INSERT INTO rate_limits(key,window,n,expires) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN window=excluded.window THEN n+1 ELSE 1 END,window=excluded.window,expires=excluded.expires RETURNING n'),/rate_limits\."window"=excluded\."window" THEN rate_limits\.n\+1/);
 assert.match(pgSchema,/BYTEA/);assert.match(pgSchema,/expires BIGINT/);assert.equal((pgSchema.match(/ENABLE ROW LEVEL SECURITY/g)||[]).length,10);
});
