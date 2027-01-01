// Runs ONLY in a fresh, isolated PostgreSQL instance (see direct/README.md).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export default async function exercise(db) {
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  const key = (role) => role.repeat(8);
  const scalar = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0]?.v;
  await db.query("insert into auth.users(id) values ($1),($2),($3)", [a, b, c]);
  await db.exec(
    'update public.machines set settings=settings||\'{"hardwareRequired":true,"tokens":true,"lab":true,"esp":true,"testAccess":"photo"}\'::jsonb',
  );
  await db.query(
    "insert into greenark_iot.provision(machine,controller_hash,camera_hash,allow_control,allow_payout) values('machine1',extensions.digest($1::text,'sha256'),extensions.digest($2::text,'sha256'),true,true)",
    [key("controller"), key("camera")],
  );
  async function user(id, op, sid = null, payload = {}) {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      return await scalar(
        "select public.greenark_action('machine1',$1,$2,$3) v",
        [op, sid, JSON.stringify(payload)],
      );
    } finally {
      await db.exec("reset role;reset request.jwt.claim.sub");
    }
  }
  async function device(kind, op, payload = {}, secret = key(kind)) {
    await db.exec("set role anon");
    try {
      return await scalar(
        "select public.greenark_device('machine1',$1,$2,$3,$4) v",
        [kind, secret, op, JSON.stringify(payload)],
      );
    } finally {
      await db.exec("reset role");
    }
  }
  const hardware = (op, p) => device("controller", op, p);
  const camera = (op, p) => device("camera", op, p);
  const take = () => hardware("take");
  const status = () =>
    hardware("status", {
      status: "Available",
      applied: 2,
      safe: true,
      bins: [21, 17, 4, 0],
    });
  const expire = (sid) =>
    db.query(
      "update public.sessions set deadline=now()-interval '1 second' where id=$1",
      [sid],
    );
  await assert.rejects(user(a, "join"));
  await assert.rejects(device("controller", "status", {}, key("camera")));
  await status();
  await camera("status", { mqtt: true });
  assert.equal(await scalar("select camera_mqtt v from public.machines"), true);
  for (let i = 0; i < 2; i++)
    await hardware("status", {
      status: "Available",
      applied: 2,
      safe: true,
      bins: [83, 26, 2, 0],
    });
  assert.equal(
    await scalar(
      "select count(*) v from public.events where message like 'Cleaning needed%'",
    ),
    1,
  );
  await status();
  await assert.rejects(user(a, "test"));
  const head = await user(a, "join"),
    next = await user(b, "join"),
    last = await user(c, "join");
  assert.equal(head.phase, "ready");
  assert.equal(next.position, 1);
  assert.equal(last.position, 2);
  await assert.rejects(user(b, "open", head.session));
  await assert.rejects(user(c, "open", last.session));
  await expire(head.session);
  assert.equal((await user(c, "sync", last.session)).position, 1);
  const sid = next.session;
  assert.equal((await user(b, "sync", sid)).phase, "ready");
  await user(c, "cancel", last.session);
  const act = (op, payload) => user(b, op, sid, payload);
  await assert.rejects(act("claim"));
  const jpg = "/9j/" + "A".repeat(180) + "/9k=";
  let first;
  for (let i = 0; i < 5; i++) {
    assert.equal((await act("open")).wake, "controller");
    if (!i) {
      await hardware("status", {
        status: "Available",
        applied: 2,
        safe: false,
      });
      assert.deepEqual(await take(), {});
      await status();
    }
    const lid = await take();
    assert.equal(lid.action, "lid");
    assert.deepEqual(await take(), {});
    await hardware("open", lid);
    await assert.rejects(
      hardware("closed", {
        ...lid,
        lidClosed: true,
        oneItem: true,
        clear: true,
      }),
    );
    await hardware("detected", lid);
    await assert.rejects(
      hardware("closed", {
        ...lid,
        lidClosed: false,
        oneItem: true,
        clear: true,
      }),
    );
    await hardware("closed", {
      ...lid,
      lidClosed: true,
      oneItem: true,
      clear: true,
    });
    assert.deepEqual(await take(), {});
    let photo = await camera("take");
    assert.equal(photo.action, "capture");
    await camera("image", { ...photo, jpeg: jpg });
    assert.ok((await act("sync")).image.startsWith("data:image/jpeg"));
    if (!i) {
      assert.equal(
        (
          await act("scores", {
            capture: photo.capture,
            scores: [0.5, 0.48, 0.02],
          })
        ).phase,
        "capture",
      );
      const again = await camera("take");
      assert.notEqual(again.capture, photo.capture);
      photo = again;
      await camera("image", { ...photo, jpeg: jpg });
    }
    assert.equal(
      (await act("scores", { capture: photo.capture, scores: [0.99, 0.01, 0] }))
        .phase,
      "position",
    );
    const sort = await take();
    assert.equal(sort.material, "metal");
    await hardware("positioned", {
      ...sort,
      aligned: true,
      lidClosed: true,
      capacityOk: true,
    });
    const tip = await take();
    const drop = {
      ...tip,
      safe: true,
      dropConfirmed: true,
      trayHome: true,
      lidClosed: true,
    };
    await assert.rejects(
      hardware("deposited", { ...drop, dropConfirmed: false }),
    );
    if (first) await assert.rejects(hardware("deposited", first));
    await hardware("deposited", drop);
    first ??= drop;
    await assert.rejects(hardware("deposited", drop));
    const r = await act("sync");
    assert.equal(r.deposits.length, i + 1);
    assert.equal(r.deposits[i].points, 5);
  }
  await assert.rejects(act("open"));
  await expire(sid);
  assert.equal((await act("sync")).phase, "summary");
  await act("claim");
  const pay = await take();
  await assert.rejects(act("claim"));
  await assert.rejects(
    hardware("claimed", { ...pay, dispensed: false, safe: true }),
  );
  await hardware("claimed", { ...pay, dispensed: true, safe: true });
  assert.equal((await act("sync")).phase, "claimed");
  assert.equal(
    await scalar(
      "select count(*) v from public.claims where state='dispensed'",
    ),
    1,
  );
  assert.equal(await scalar("select count(*) v from greenark_iot.frames"), 0);
  await db.query("update public.profiles set role='admin' where id=$1", [a]);
  const test = await user(a, "test");
  const photo = await camera("take");
  assert.equal(photo.test, true);
  await camera("image", { ...photo, jpeg: jpg });
  assert.ok((await user(a, "sync", test.session)).image);
  assert.equal(await scalar("select count(*) v from greenark_iot.frames"), 0);
  const fresh = await user(b, "join");
  await user(b, "open", fresh.session);
  await take();
  await expire(fresh.session);
  assert.ok((await user(b, "sync", fresh.session)).error);
  await assert.rejects(user(c, "join"));
  console.log(
    "PASS: authentication, FIFO, timeout, capture, rescan, five drops, duplicate refusal, single payout, camera test and fault lock.",
  );
}
