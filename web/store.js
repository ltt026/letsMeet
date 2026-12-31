// Everything that touches the database. Plain SQL, so it can move to another SQLite host.
import { DatabaseSync } from 'node:sqlite';
export function openStore(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, tz TEXT NOT NULL, state TEXT NOT NULL, version INTEGER NOT NULL, wake INTEGER, touched INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS plans_wake ON plans (wake) WHERE wake IS NOT NULL;
    CREATE INDEX IF NOT EXISTS plans_touched ON plans (touched);
    CREATE TABLE IF NOT EXISTS members (token TEXT PRIMARY KEY, plan TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, person TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS members_plan ON members (plan, person);
    CREATE TABLE IF NOT EXISTS usage (day INTEGER NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID;`);
  const q = Object.fromEntries(Object.entries({
    add: 'INSERT INTO plans (id, tz, state, version, wake, touched) VALUES (?, ?, ?, 1, ?, ?)',
    get: 'SELECT id, tz, state, version, wake FROM plans WHERE id = ?', version: 'SELECT version FROM plans WHERE id = ?',
    save: 'UPDATE plans SET state = ?, version = version + 1, wake = ?, touched = COALESCE(?, touched) WHERE id = ?',
    due: 'SELECT id FROM plans WHERE wake <= ? ORDER BY wake LIMIT 200', old: 'DELETE FROM plans WHERE touched < ?', oldUsage: 'DELETE FROM usage WHERE day < ?', drop: 'DELETE FROM plans WHERE id = ?',
    join: 'INSERT INTO members (token, plan, person) VALUES (?, ?, ?)', who: 'SELECT person FROM members WHERE token = ? AND plan = ?', claimed: 'SELECT DISTINCT person FROM members WHERE plan = ?', release: 'DELETE FROM members WHERE plan = ? AND person = ?',
    count: 'INSERT INTO usage (day, key, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1 RETURNING n', used: 'SELECT n FROM usage WHERE day = ? AND key = ?',
  }).map(([k, sql]) => [k, db.prepare(sql)]));
  db.exec('PRAGMA foreign_keys = ON');
  return {
    addPlan: (id, tz, s, wake, now) => q.add.run(id, tz, JSON.stringify(s), wake, now),
    plan: id => { const r = q.get.get(id); return r && { id: r.id, tz: r.tz, version: r.version, wake: r.wake, s: JSON.parse(r.state) }; },
    version: id => q.version.get(id)?.version ?? null,
    save: (id, s, wake, now) => q.save.run(JSON.stringify(s), wake, now, id),
    due: now => q.due.all(now).map(r => r.id),
    drop: id => q.drop.run(id),
    clean: (before, day) => { q.old.run(before); q.oldUsage.run(day); },
    join: (token, plan, person) => q.join.run(token, plan, person), who: (token, plan) => q.who.get(token, plan)?.person ?? null,
    claimed: plan => new Set(q.claimed.all(plan).map(r => r.person)), release: (plan, person) => q.release.run(plan, person),
    count: (day, key) => q.count.get(day, key).n, used: (day, key) => q.used.get(day, key)?.n ?? 0,
    close: () => db.close(),
  };
}
