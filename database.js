import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";

export const STARTING_COINS = 500;

const sqliteSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, username TEXT, salt BLOB NOT NULL, hash BLOB NOT NULL,
    games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
    verified_at INTEGER, display_name TEXT
  );
  CREATE TABLE IF NOT EXISTS wallets (
    owner TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),
    owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS guest_migrations (
    guest_owner TEXT PRIMARY KEY, account_email TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    email TEXT PRIMARY KEY, token_hash BLOB NOT NULL,
    expires_at INTEGER NOT NULL, requested_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_accounts (
    email TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS email_verifications (
    email TEXT PRIMARY KEY, token_hash BLOB NOT NULL,
    expires_at INTEGER NOT NULL, requested_at INTEGER NOT NULL
  );
`;

const postgresSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, username TEXT, salt BYTEA NOT NULL, hash BYTEA NOT NULL,
    games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
    verified_at BIGINT, display_name TEXT
  );
  CREATE TABLE IF NOT EXISTS wallets (
    owner TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),
    owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS guest_migrations (
    guest_owner TEXT PRIMARY KEY, account_email TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    email TEXT PRIMARY KEY, token_hash BYTEA NOT NULL,
    expires_at BIGINT NOT NULL, requested_at BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_accounts (
    email TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS email_verifications (
    email TEXT PRIMARY KEY, token_hash BYTEA NOT NULL,
    expires_at BIGINT NOT NULL, requested_at BIGINT NOT NULL
  );
`;

function mergeWallets(guest,account) {
  const guestOwned = JSON.parse(guest.owned);
  const accountOwned = account ? JSON.parse(account.owned) : [];
  return {
    coins:account ? account.coins+guest.coins : guest.coins,
    owned:[...new Set([...accountOwned,...guestOwned])],
    equipped:{
      ...JSON.parse(guest.equipped),
      ...(account ? JSON.parse(account.equipped) : {})
    }
  };
}

function createSqliteDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(sqliteSchema);
  const accountColumns = new Set(db.prepare("PRAGMA table_info(accounts)").all().map(column=>column.name));
  if (!accountColumns.has("username")) db.exec("ALTER TABLE accounts ADD COLUMN username TEXT");
  if (!accountColumns.has("verified_at")) {
    db.exec("ALTER TABLE accounts ADD COLUMN verified_at INTEGER");
    db.exec("UPDATE accounts SET verified_at=0 WHERE verified_at IS NULL");
  }
  if (!accountColumns.has("display_name")) db.exec("ALTER TABLE accounts ADD COLUMN display_name TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS accounts_username_unique ON accounts(lower(username)) WHERE username IS NOT NULL");
  return {
    async getWallet(owner) {
      return db.prepare("SELECT coins,owned,equipped FROM wallets WHERE owner=?").get(owner);
    },
    async saveWallet(owner, {coins,owned,equipped}) {
      db.prepare(`INSERT INTO wallets(owner,coins,owned,equipped) VALUES(?,?,?,?)
        ON CONFLICT(owner) DO UPDATE SET coins=excluded.coins,owned=excluded.owned,equipped=excluded.equipped`)
        .run(owner,coins,JSON.stringify(owned),JSON.stringify(equipped));
    },
    async mergeGuestData(guestOwner,email,{games,wins}) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const claimed = db.prepare(`INSERT OR IGNORE INTO guest_migrations(guest_owner,account_email)
          VALUES(?,?)`).run(guestOwner,email);
        if (!claimed.changes) {
          db.exec("COMMIT");
          return false;
        }
        const guestWallet = db.prepare("SELECT coins,owned,equipped FROM wallets WHERE owner=?").get(guestOwner);
        if (guestWallet) {
          const accountWallet = db.prepare("SELECT coins,owned,equipped FROM wallets WHERE owner=?").get(email);
          const merged = mergeWallets(guestWallet,accountWallet);
          db.prepare(`INSERT INTO wallets(owner,coins,owned,equipped) VALUES(?,?,?,?)
            ON CONFLICT(owner) DO UPDATE SET coins=excluded.coins,owned=excluded.owned,equipped=excluded.equipped`)
            .run(email,merged.coins,JSON.stringify(merged.owned),JSON.stringify(merged.equipped));
        }
        const updated = db.prepare("UPDATE accounts SET games=games+?,wins=wins+? WHERE email=?")
          .run(games,wins,email);
        if (!updated.changes) throw new Error("Cannot merge guest data into a missing account");
        db.exec("COMMIT");
        return true;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async getAccount(email) {
      return db.prepare("SELECT salt,hash FROM accounts WHERE email=?").get(email);
    },
    async getAccountByLogin(identifier) {
      return db.prepare(`SELECT email,username,salt,hash,verified_at FROM accounts
        WHERE email=? OR lower(username)=lower(?)`).get(identifier.toLowerCase(),identifier);
    },
    async createAccount(email,salt,hash) {
      return db.prepare("INSERT OR IGNORE INTO accounts(email,salt,hash,verified_at) VALUES(?,?,?,0)")
        .run(email,salt,hash).changes>0;
    },
    async createPendingAccount(email,username,salt,hash,tokenHash,expiresAt,requestedAt) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const duplicate = db.prepare(`SELECT 1 FROM accounts
          WHERE email=? OR lower(username)=lower(?)`).get(email,username);
        if (duplicate) {
          db.exec("COMMIT");
          return false;
        }
        db.prepare(`INSERT INTO accounts(email,username,salt,hash,verified_at)
          VALUES(?,?,?,?,NULL)`).run(email,username,salt,hash);
        db.prepare(`INSERT INTO email_verifications(email,token_hash,expires_at,requested_at)
          VALUES(?,?,?,?)`).run(email,tokenHash,expiresAt,requestedAt);
        db.exec("COMMIT");
        return true;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async createEmailVerification(email,tokenHash,expiresAt,requestedAt) {
      const account = db.prepare("SELECT verified_at FROM accounts WHERE email=?").get(email);
      if (!account || account.verified_at!==null) return false;
      const previous = db.prepare("SELECT requested_at FROM email_verifications WHERE email=?").get(email);
      if (previous && previous.requested_at>requestedAt-60000) return false;
      db.prepare(`INSERT INTO email_verifications(email,token_hash,expires_at,requested_at) VALUES(?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,
          expires_at=excluded.expires_at,requested_at=excluded.requested_at`)
        .run(email,tokenHash,expiresAt,requestedAt);
      return true;
    },
    async verifyEmail(tokenHash,now) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = db.prepare("SELECT email FROM email_verifications WHERE token_hash=? AND expires_at>?")
          .get(tokenHash,now);
        if (!row) {
          db.exec("COMMIT");
          return null;
        }
        const updated = db.prepare("UPDATE accounts SET verified_at=? WHERE email=? AND verified_at IS NULL")
          .run(now,row.email);
        db.prepare("DELETE FROM email_verifications WHERE email=?").run(row.email);
        db.exec("COMMIT");
        return updated.changes ? row.email : null;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async loginWithGoogle(email,subject,salt,hash,verifiedAt) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const bySubject = db.prepare("SELECT email FROM google_accounts WHERE subject=?").get(subject);
        if (bySubject) {
          db.exec("COMMIT");
          return bySubject.email;
        }
        const byEmail = db.prepare("SELECT subject FROM google_accounts WHERE email=?").get(email);
        if (byEmail) {
          db.exec("COMMIT");
          return null;
        }
        const account = db.prepare("SELECT verified_at FROM accounts WHERE email=?").get(email);
        if (account && account.verified_at===null) {
          db.prepare("UPDATE accounts SET verified_at=? WHERE email=?").run(verifiedAt,email);
        } else if (!account) {
          db.prepare(`INSERT INTO accounts(email,username,salt,hash,verified_at)
            VALUES(?,NULL,?,?,?)`).run(email,salt,hash,verifiedAt);
        }
        db.prepare("INSERT INTO google_accounts(email,subject) VALUES(?,?)").run(email,subject);
        db.exec("COMMIT");
        return email;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async createPasswordReset(email,tokenHash,expiresAt,requestedAt) {
      if (!db.prepare("SELECT 1 FROM accounts WHERE email=? AND verified_at IS NOT NULL").get(email)) return false;
      const previous = db.prepare("SELECT requested_at FROM password_resets WHERE email=?").get(email);
      if (previous && previous.requested_at>requestedAt-60000) return false;
      db.prepare(`INSERT INTO password_resets(email,token_hash,expires_at,requested_at) VALUES(?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,
          expires_at=excluded.expires_at,requested_at=excluded.requested_at`)
        .run(email,tokenHash,expiresAt,requestedAt);
      return true;
    },
    async resetPassword(tokenHash,salt,hash,now) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = db.prepare("SELECT email FROM password_resets WHERE token_hash=? AND expires_at>?")
          .get(tokenHash,now);
        if (!row) {
          db.exec("COMMIT");
          return null;
        }
        const result = db.prepare("UPDATE accounts SET salt=?,hash=? WHERE email=?")
          .run(salt,hash,row.email);
        db.prepare("DELETE FROM password_resets WHERE email=?").run(row.email);
        db.exec("COMMIT");
        return result.changes ? row.email : null;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    async getStats(email) {
      return db.prepare("SELECT games,wins FROM accounts WHERE email=?").get(email) ?? null;
    },
    async getDisplayName(email) {
      return db.prepare("SELECT display_name FROM accounts WHERE email=?").get(email)?.display_name ?? null;
    },
    async saveDisplayName(email,name) {
      return db.prepare("UPDATE accounts SET display_name=? WHERE email=?").run(name,email).changes>0;
    },
    async recordGame(email,won) {
      db.prepare("UPDATE accounts SET games=games+1,wins=wins+? WHERE email=?").run(won,email);
    },
    async creditWallet(owner,coins) {
      db.prepare(`INSERT INTO wallets(owner,coins) VALUES(?,?)
        ON CONFLICT(owner) DO UPDATE SET coins=coins+excluded.coins`).run(owner,STARTING_COINS+coins);
    },
    async close() {
      db.close();
    }
  };
}

async function createPostgresDatabase(connectionString) {
  const pool = new Pool({connectionString,max:5,connectionTimeoutMillis:10000});
  try {
    await pool.query(postgresSchema);
    const verifiedColumn = await pool.query(`SELECT 1 FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name='accounts' AND column_name='verified_at'`);
    await pool.query("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS username TEXT");
    await pool.query("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS verified_at BIGINT");
    await pool.query("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS display_name TEXT");
    if (!verifiedColumn.rowCount)
      await pool.query("UPDATE accounts SET verified_at=0 WHERE verified_at IS NULL");
    await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS accounts_username_unique ON accounts(lower(username)) WHERE username IS NOT NULL");
  } catch (err) {
    await pool.end();
    throw err;
  }
  return {
    async getWallet(owner) {
      return (await pool.query("SELECT coins,owned,equipped FROM wallets WHERE owner=$1",[owner])).rows[0];
    },
    async saveWallet(owner, {coins,owned,equipped}) {
      await pool.query(`INSERT INTO wallets(owner,coins,owned,equipped) VALUES($1,$2,$3,$4)
        ON CONFLICT(owner) DO UPDATE SET coins=EXCLUDED.coins,owned=EXCLUDED.owned,equipped=EXCLUDED.equipped`,
      [owner,coins,JSON.stringify(owned),JSON.stringify(equipped)]);
    },
    async mergeGuestData(guestOwner,email,{games,wins}) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const claimed = await client.query(`INSERT INTO guest_migrations(guest_owner,account_email)
          VALUES($1,$2) ON CONFLICT(guest_owner) DO NOTHING RETURNING guest_owner`,[guestOwner,email]);
        if (!claimed.rowCount) {
          await client.query("COMMIT");
          return false;
        }
        const guestWallet = (await client.query(
          "SELECT coins,owned,equipped FROM wallets WHERE owner=$1 FOR UPDATE",[guestOwner]
        )).rows[0];
        if (guestWallet) {
          const inserted = await client.query(`INSERT INTO wallets(owner,coins,owned,equipped)
            VALUES($1,$2,$3,$4) ON CONFLICT(owner) DO NOTHING`,
          [email,guestWallet.coins,guestWallet.owned,guestWallet.equipped]);
          if (!inserted.rowCount) {
            const accountWallet = (await client.query(
              "SELECT coins,owned,equipped FROM wallets WHERE owner=$1 FOR UPDATE",[email]
            )).rows[0];
            const merged = mergeWallets(guestWallet,accountWallet);
            await client.query(`UPDATE wallets SET coins=$2,owned=$3,equipped=$4 WHERE owner=$1`,
              [email,merged.coins,JSON.stringify(merged.owned),JSON.stringify(merged.equipped)]);
          }
        }
        const updated = await client.query(
          "UPDATE accounts SET games=games+$2,wins=wins+$3 WHERE email=$1",[email,games,wins]
        );
        if (!updated.rowCount) throw new Error("Cannot merge guest data into a missing account");
        await client.query("COMMIT");
        return true;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async getAccount(email) {
      return (await pool.query("SELECT salt,hash FROM accounts WHERE email=$1",[email])).rows[0];
    },
    async getAccountByLogin(identifier) {
      return (await pool.query(`SELECT email,username,salt,hash,verified_at FROM accounts
        WHERE email=$1 OR lower(username)=lower($1)`,[identifier.toLowerCase()])).rows[0];
    },
    async createAccount(email,salt,hash) {
      const result = await pool.query(
        "INSERT INTO accounts(email,salt,hash,verified_at) VALUES($1,$2,$3,0) ON CONFLICT(email) DO NOTHING",
        [email,salt,hash]
      );
      return result.rowCount>0;
    },
    async createPendingAccount(email,username,salt,hash,tokenHash,expiresAt,requestedAt) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const duplicate = await client.query(`SELECT 1 FROM accounts
          WHERE email=$1 OR lower(username)=lower($2) FOR UPDATE`,[email,username]);
        if (duplicate.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }
        await client.query(
          "INSERT INTO accounts(email,username,salt,hash,verified_at) VALUES($1,$2,$3,$4,NULL)",
          [email,username,salt,hash]
        );
        await client.query(`INSERT INTO email_verifications(email,token_hash,expires_at,requested_at)
          VALUES($1,$2,$3,$4)`,[email,tokenHash,expiresAt,requestedAt]);
        await client.query("COMMIT");
        return true;
      } catch (err) {
        await client.query("ROLLBACK");
        if (err.code==="23505") return false;
        throw err;
      } finally {
        client.release();
      }
    },
    async createEmailVerification(email,tokenHash,expiresAt,requestedAt) {
      const result = await pool.query(`INSERT INTO email_verifications(email,token_hash,expires_at,requested_at)
        SELECT email,$2,$3,$4 FROM accounts WHERE email=$1 AND verified_at IS NULL
        ON CONFLICT(email) DO UPDATE SET token_hash=EXCLUDED.token_hash,
          expires_at=EXCLUDED.expires_at,requested_at=EXCLUDED.requested_at
        WHERE email_verifications.requested_at<=EXCLUDED.requested_at-60000
        RETURNING email`,[email,tokenHash,expiresAt,requestedAt]);
      return result.rowCount>0;
    },
    async verifyEmail(tokenHash,now) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await client.query(
          "SELECT email FROM email_verifications WHERE token_hash=$1 AND expires_at>$2 FOR UPDATE",
          [tokenHash,now]
        );
        const email = result.rows[0]?.email;
        if (!email) {
          await client.query("ROLLBACK");
          return null;
        }
        const updated = await client.query(
          "UPDATE accounts SET verified_at=$1 WHERE email=$2 AND verified_at IS NULL RETURNING email",
          [now,email]
        );
        await client.query("DELETE FROM email_verifications WHERE email=$1",[email]);
        await client.query("COMMIT");
        return updated.rows[0]?.email ?? null;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async loginWithGoogle(email,subject,salt,hash,verifiedAt) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const bySubject = await client.query(
          "SELECT email FROM google_accounts WHERE subject=$1 FOR UPDATE",[subject]
        );
        if (bySubject.rows[0]) {
          await client.query("COMMIT");
          return bySubject.rows[0].email;
        }
        const byEmail = await client.query(
          "SELECT subject FROM google_accounts WHERE email=$1 FOR UPDATE",[email]
        );
        if (byEmail.rows[0]) {
          await client.query("ROLLBACK");
          return null;
        }
        const account = await client.query(
          "SELECT verified_at FROM accounts WHERE email=$1 FOR UPDATE",[email]
        );
        if (account.rows[0]?.verified_at===null) {
          await client.query("UPDATE accounts SET verified_at=$2 WHERE email=$1",[email,verifiedAt]);
        } else if (!account.rows[0]) {
          await client.query(
            "INSERT INTO accounts(email,username,salt,hash,verified_at) VALUES($1,NULL,$2,$3,$4)",
            [email,salt,hash,verifiedAt]
          );
        }
        await client.query("INSERT INTO google_accounts(email,subject) VALUES($1,$2)",[email,subject]);
        await client.query("COMMIT");
        return email;
      } catch (err) {
        await client.query("ROLLBACK");
        if (err.code==="23505") {
          const identity = await pool.query("SELECT email FROM google_accounts WHERE subject=$1",[subject]);
          return identity.rows[0]?.email ?? null;
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async createPasswordReset(email,tokenHash,expiresAt,requestedAt) {
      const result = await pool.query(`INSERT INTO password_resets(email,token_hash,expires_at,requested_at)
        SELECT email,$2,$3,$4 FROM accounts WHERE email=$1 AND verified_at IS NOT NULL
        ON CONFLICT(email) DO UPDATE SET token_hash=EXCLUDED.token_hash,
          expires_at=EXCLUDED.expires_at,requested_at=EXCLUDED.requested_at
        WHERE password_resets.requested_at<=EXCLUDED.requested_at-60000
        RETURNING email`,[email,tokenHash,expiresAt,requestedAt]);
      return result.rowCount>0;
    },
    async resetPassword(tokenHash,salt,hash,now) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await client.query(
          "SELECT email FROM password_resets WHERE token_hash=$1 AND expires_at>$2 FOR UPDATE",
          [tokenHash,now]
        );
        const email = result.rows[0]?.email;
        if (!email) {
          await client.query("ROLLBACK");
          return null;
        }
        const updated = await client.query(
          "UPDATE accounts SET salt=$1,hash=$2 WHERE email=$3 RETURNING email",[salt,hash,email]
        );
        await client.query("DELETE FROM password_resets WHERE email=$1",[email]);
        await client.query("COMMIT");
        return updated.rows[0]?.email ?? null;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async getStats(email) {
      return (await pool.query("SELECT games,wins FROM accounts WHERE email=$1",[email])).rows[0] ?? null;
    },
    async getDisplayName(email) {
      return (await pool.query("SELECT display_name FROM accounts WHERE email=$1",[email])).rows[0]?.display_name ?? null;
    },
    async saveDisplayName(email,name) {
      const result = await pool.query("UPDATE accounts SET display_name=$2 WHERE email=$1",[email,name]);
      return result.rowCount>0;
    },
    async recordGame(email,won) {
      await pool.query("UPDATE accounts SET games=games+1,wins=wins+$2 WHERE email=$1",[email,won]);
    },
    async creditWallet(owner,coins) {
      await pool.query(`INSERT INTO wallets(owner,coins) VALUES($1,$2)
        ON CONFLICT(owner) DO UPDATE SET coins=wallets.coins+EXCLUDED.coins`,
      [owner,STARTING_COINS+coins]);
    },
    async close() {
      await pool.end();
    }
  };
}

export async function createDatabase(filename) {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString && filename===undefined) {
    if (!/^postgres(?:ql)?:\/\//i.test(connectionString))
      throw new Error("DATABASE_URL must be a PostgreSQL connection string");
    return createPostgresDatabase(connectionString);
  }
  if (connectionString && filename!==undefined)
    return createSqliteDatabase(filename);
  return createSqliteDatabase(filename ?? join(homedir(),".bangbangbang.sqlite"));
}
