import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";

const sqliteSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, salt BLOB NOT NULL, hash BLOB NOT NULL,
    games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS wallets (
    owner TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),
    owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}'
  );
`;

const postgresSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    email TEXT PRIMARY KEY, salt BYTEA NOT NULL, hash BYTEA NOT NULL,
    games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS wallets (
    owner TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),
    owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}'
  );
`;

function createSqliteDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(sqliteSchema);
  return {
    async getWallet(owner) {
      return db.prepare("SELECT coins,owned,equipped FROM wallets WHERE owner=?").get(owner);
    },
    async saveWallet(owner, {coins,owned,equipped}) {
      db.prepare(`INSERT INTO wallets(owner,coins,owned,equipped) VALUES(?,?,?,?)
        ON CONFLICT(owner) DO UPDATE SET coins=excluded.coins,owned=excluded.owned,equipped=excluded.equipped`)
        .run(owner,coins,JSON.stringify(owned),JSON.stringify(equipped));
    },
    async getAccount(email) {
      return db.prepare("SELECT salt,hash FROM accounts WHERE email=?").get(email);
    },
    async createAccount(email,salt,hash) {
      return db.prepare("INSERT OR IGNORE INTO accounts(email,salt,hash) VALUES(?,?,?)")
        .run(email,salt,hash).changes>0;
    },
    async getStats(email) {
      return db.prepare("SELECT games,wins FROM accounts WHERE email=?").get(email) ?? null;
    },
    async recordGame(email,won) {
      db.prepare("UPDATE accounts SET games=games+1,wins=wins+? WHERE email=?").run(won,email);
    },
    async creditWallet(owner,coins) {
      db.prepare(`INSERT INTO wallets(owner,coins) VALUES(?,?)
        ON CONFLICT(owner) DO UPDATE SET coins=coins+excluded.coins`).run(owner,coins);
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
    async getAccount(email) {
      return (await pool.query("SELECT salt,hash FROM accounts WHERE email=$1",[email])).rows[0];
    },
    async createAccount(email,salt,hash) {
      const result = await pool.query(
        "INSERT INTO accounts(email,salt,hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING",
        [email,salt,hash]
      );
      return result.rowCount>0;
    },
    async getStats(email) {
      return (await pool.query("SELECT games,wins FROM accounts WHERE email=$1",[email])).rows[0] ?? null;
    },
    async recordGame(email,won) {
      await pool.query("UPDATE accounts SET games=games+1,wins=wins+$2 WHERE email=$1",[email,won]);
    },
    async creditWallet(owner,coins) {
      await pool.query(`INSERT INTO wallets(owner,coins) VALUES($1,$2)
        ON CONFLICT(owner) DO UPDATE SET coins=wallets.coins+EXCLUDED.coins`,[owner,coins]);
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
