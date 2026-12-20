import test from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "./database.js";

test("starting coins are granted once and match rewards accumulate",async t=>{
  const db = await createDatabase(":memory:");
  t.after(()=>db.close());

  await db.creditWallet("guest:test",50);
  assert.equal((await db.getWallet("guest:test")).coins,550);

  await db.creditWallet("guest:test",50);
  assert.equal((await db.getWallet("guest:test")).coins,600);

  await db.creditWallet("guest:test",10);
  assert.equal((await db.getWallet("guest:test")).coins,610);
});
