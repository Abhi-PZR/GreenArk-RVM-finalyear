import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export default async function (db) {
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2),($3)", [a, b, c]);
  async function request(id, sql, args = []) {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      return (await db.query(sql, args)).rows[0].r;
    } finally {
      await db.exec("reset role;reset request.jwt.claim.sub");
    }
  }
  const act = (id, op, sid = id) =>
    request(id, "select public.software_turn('machine1',$1,$2) r", [sid, op]);
  const budget = () =>
    request(a, "select public.test_event_access('machine1',6) r");
  assert.equal((await act(a, "join")).seconds, 5);
  assert.equal((await act(b, "join")).ahead, 1);
  assert.equal((await act(c, "join")).ahead, 2);
  assert.equal((await act(b, "open")).phase, "waiting");
  assert.equal((await act(c, "open", a)).phase, "ended");
  await db.query(
    "update greenark_iot.test_turns set expires_at=now() where id=$1",
    [a],
  );
  assert.equal((await act(b, "sync")).phase, "ready");
  assert.equal((await act(b, "open")).phase, "scanning");
  assert.equal((await act(c, "sync")).ahead, 1);
  await act(b, "release");
  assert.equal((await act(c, "sync")).phase, "ready");
  await act(c, "release");
  for (let i = 0; i < 25; i++) assert.ok((await budget()).allowed);
  assert.equal((await budget()).allowed, false);
  await assert.rejects(
    db.query(
      "insert into public.sessions(id,machine,owner,state) values(gen_random_uuid(),'machine1',$1,'active')",
      [a],
    ),
  );
  await db.exec(
    "update public.machines set settings=settings||'{\"hardwareRequired\":true}'",
  );
  assert.equal((await act(c, "join")).phase, "ended");
  for (const table of ["sessions", "deposits", "claims"])
    assert.equal(
      (await db.query("select * from public." + table)).rows.length,
      0,
    );
  console.log(
    "PASS separate software queue, expiry, ordering, rate limits, access, mode exclusion and no credits",
  );
}
