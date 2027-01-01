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
    CREATE TABLE IF NOT EXISTS emails (plan TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, person TEXT NOT NULL, address TEXT NOT NULL, seen INTEGER NOT NULL, due INTEGER, sent INTEGER NOT NULL DEFAULT 0, opened INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (plan, person)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS emails_due ON emails (due) WHERE due IS NOT NULL;
    CREATE TABLE IF NOT EXISTS chats (chat TEXT PRIMARY KEY, plan TEXT, person TEXT, seen INTEGER NOT NULL DEFAULT 0, due INTEGER, tries INTEGER NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 0, draft TEXT, touched INTEGER NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS chats_plan ON chats (plan, person);
    CREATE INDEX IF NOT EXISTS chats_due ON chats (due) WHERE due IS NOT NULL;
    CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, plan TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, person TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS codes_person ON codes (plan, person);
    CREATE TABLE IF NOT EXISTS usage (day INTEGER NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID;`);
  const q = Object.fromEntries(Object.entries({
    add: 'INSERT INTO plans (id, tz, state, version, wake, touched) VALUES (?, ?, ?, 1, ?, ?)',
    get: 'SELECT id, tz, state, version, wake FROM plans WHERE id = ?', version: 'SELECT version FROM plans WHERE id = ?',
    save: 'UPDATE plans SET state = ?, version = version + 1, wake = ?, touched = COALESCE(?, touched) WHERE id = ?',
    due: 'SELECT id FROM plans WHERE wake <= ? ORDER BY wake LIMIT 200', old: 'DELETE FROM plans WHERE touched < ?', oldUsage: 'DELETE FROM usage WHERE day < ?', drop: 'DELETE FROM plans WHERE id = ?',
    join: 'INSERT INTO members (token, plan, person) VALUES (?, ?, ?)', who: 'SELECT person FROM members WHERE token = ? AND plan = ?', claimed: 'SELECT DISTINCT person FROM members WHERE plan = ?', release: 'DELETE FROM members WHERE plan = ? AND person = ?',
    chat: 'SELECT * FROM chats WHERE chat = ?', chatOf: 'SELECT * FROM chats WHERE plan = ? AND person = ?', chatsIn: 'SELECT * FROM chats WHERE plan = ?', putChat: 'INSERT OR REPLACE INTO chats (chat, plan, person, seen, draft, touched) VALUES (?, ?, ?, ?, ?, ?)', chatDue: 'UPDATE chats SET due = ?, tries = ? WHERE chat = ?', chatSeen: 'UPDATE chats SET seen = ?, due = NULL, tries = 0 WHERE chat = ?', chatRetry: 'UPDATE chats SET seen = ?, due = ?, tries = ?, shared = ? WHERE chat = ? AND plan = ? AND person = ?', chatUnshared: 'UPDATE chats SET shared = 0 WHERE chat = ? AND plan = ? AND person = ?', chatShared: 'UPDATE chats SET shared = 1 WHERE chat = ?', dueChats: 'SELECT * FROM chats WHERE due <= ? ORDER BY due LIMIT 50',
    freeChats: 'DELETE FROM chats WHERE plan = ? AND person = ?', oldChats: 'DELETE FROM chats WHERE touched < ? AND (plan IS NULL OR plan NOT IN (SELECT id FROM plans))', codeFor: 'SELECT code FROM codes WHERE plan = ? AND person = ?', putCode: 'INSERT INTO codes (code, plan, person) VALUES (?, ?, ?)', useCode: 'DELETE FROM codes WHERE code = ? RETURNING plan, person', dropCodes: 'DELETE FROM codes WHERE plan = ? AND person = ?',
    setEmail: 'INSERT INTO emails (plan, person, address, seen) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET address = excluded.address, seen = excluded.seen, due = NULL, sent = 0, opened = 0', dropEmail: 'DELETE FROM emails WHERE plan = ? AND person = ?', emails: 'SELECT * FROM emails WHERE plan = ?', email: 'SELECT * FROM emails WHERE plan = ? AND person = ?',
    dueEmails: 'SELECT * FROM emails WHERE due <= ? ORDER BY due LIMIT 50', dueAt: 'UPDATE emails SET due = ? WHERE plan = ? AND person = ?', sawUpTo: 'UPDATE emails SET seen = ?, due = NULL WHERE plan = ? AND person = ?', sentTo: 'UPDATE emails SET seen = ?, due = NULL, sent = sent + 1 WHERE plan = ? AND person = ?', unsent: 'UPDATE emails SET seen = ?, due = ?, sent = MAX(sent - 1, 0) WHERE plan = ? AND person = ? AND address = ?', openedBy: 'UPDATE emails SET opened = 1 WHERE plan = ? AND person = ?',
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
    clean: (before, day) => { q.old.run(before); q.oldChats.run(before); q.oldUsage.run(day); },
    join: (token, plan, person) => q.join.run(token, plan, person), who: (token, plan) => q.who.get(token, plan)?.person ?? null,
    claimed: plan => new Set(q.claimed.all(plan).map(r => r.person)), release: (plan, person) => { q.release.run(plan, person); q.dropEmail.run(plan, person); q.freeChats.run(plan, person); q.dropCodes.run(plan, person); },
    count: (day, key) => q.count.get(day, key).n, used: (day, key) => q.used.get(day, key)?.n ?? 0,
    chat: id => q.chat.get(id), chatOf: (plan, person) => q.chatOf.get(plan, person), chatsIn: plan => q.chatsIn.all(plan), dueChats: now => q.dueChats.all(now), chatDue: (at, tries, chat) => q.chatDue.run(at, tries, chat), chatSeen: (n, chat) => q.chatSeen.run(n, chat), chatRetry: (seen, at, tries, shared, chat, plan, person) => q.chatRetry.run(seen, at, tries, shared, chat, plan, person), chatUnshared: (chat, plan, person) => q.chatUnshared.run(chat, plan, person), chatShared: chat => q.chatShared.run(chat),
    putChat: (chat, plan, person, seen, draft, now) => { if (plan) q.freeChats.run(plan, person); q.putChat.run(chat, plan, person, seen, draft, now); }, codeFor: (plan, person) => q.codeFor.get(plan, person)?.code, putCode: (code, plan, person) => q.putCode.run(code, plan, person), useCode: code => q.useCode.get(code),
    setEmail: (plan, person, address, seen) => q.setEmail.run(plan, person, address, seen), dropEmail: (plan, person) => q.dropEmail.run(plan, person), emails: plan => q.emails.all(plan), email: (plan, person) => q.email.get(plan, person), dueEmails: now => q.dueEmails.all(now),
    dueAt: (at, plan, person) => q.dueAt.run(at, plan, person), sawUpTo: (n, plan, person) => q.sawUpTo.run(n, plan, person), sentTo: (n, plan, person) => q.sentTo.run(n, plan, person), unsent: (seen, at, plan, person, address) => q.unsent.run(seen, at, plan, person, address), openedBy: (plan, person) => q.openedBy.run(plan, person),
    close: () => db.close(),
  };
}
