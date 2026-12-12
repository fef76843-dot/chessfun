// Cloudflare Pages Function: POST /api/social
// Unique usernames, friends and a global leaderboard, stored in the KV namespace bound as PROFILES.
// Each account is a username plus a secret "recovery key" generated in the player's browser.
// Only a salted SHA-256 hash of the key is stored. No emails or passwords are involved.

const J = (b, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const NAME = /^[A-Za-z0-9_]{3,20}$/;
const KEY = /^[a-f0-9]{64}$/;
const RESERVED = new Set(["admin", "administrator", "guest", "chessfun", "moderator", "mod", "system", "support", "root", "null", "undefined", "you", "bot", "staff", "owner"]);
const MAX_FRIENDS = 100, MAX_PENDING = 50;

const lc = s => String(s || "").toLowerCase();
const num = (v, max = 1e7) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

async function hashKey(user, secret) {
  const data = new TextEncoder().encode("chessfun:" + lc(user) + ":" + secret);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const pub = r => ({ name: r.name, elo: r.elo | 0, avatar: r.avatar || "😎", ach: r.ach | 0, streak: r.streak | 0, wins: r.wins | 0, games: r.games | 0, seen: r.seen | 0 });

export async function onRequestPost({ request, env }) {
  const kv = env.PROFILES;
  if (!kv) return J({ error: "backend not configured" }, 503);
  let b;
  try { b = await request.json(); } catch (e) { return J({ error: "bad json" }, 400); }
  if (!b || typeof b.op !== "string") return J({ error: "bad request" }, 400);

  const load = async name => { const t = await kv.get("u:" + lc(name)); return t ? JSON.parse(t) : null; };
  const save = r => kv.put("u:" + lc(r.name), JSON.stringify(r));

  // ----- no-auth ops -----
  if (b.op === "check") {
    const n = String(b.user || "");
    if (!NAME.test(n)) return J({ available: false, reason: "3–20 letters, numbers or _" });
    if (RESERVED.has(lc(n))) return J({ available: false, reason: "That name is reserved" });
    return J({ available: !(await load(n)) });
  }
  if (b.op === "board") {
    const t = await kv.get("board");
    return J({ board: t ? JSON.parse(t) : [] });
  }

  // ----- claim / login -----
  const user = String(b.user || ""), secret = String(b.secret || "");
  if (!NAME.test(user) || !KEY.test(secret)) return J({ error: "invalid name or key" }, 400);

  if (b.op === "claim") {
    if (RESERVED.has(lc(user))) return J({ error: "reserved" }, 409);
    if (await load(user)) return J({ error: "taken" }, 409);
    const rec = { name: user, hash: await hashKey(user, secret), elo: 400, avatar: "😎", ach: 0, streak: 0, wins: 0, games: 0, seen: Date.now(), friends: [], inc: [], out: [] };
    await save(rec);
    return J({ ok: true });
  }

  const me = await load(user);
  if (!me || me.hash !== (await hashKey(user, secret))) return J({ error: "unauthorized" }, 401);

  const view = async () => {
    const get = async list => (await Promise.all(list.map(load))).filter(Boolean).map(pub);
    return { me: pub(me), friends: await get(me.friends), incoming: await get(me.inc), outgoing: me.out.map(n => n) };
  };

  if (b.op === "login") return J({ ok: true, name: me.name, ...(await view()) });

  if (b.op === "sync") {
    const p = b.pub || {};
    me.elo = num(p.elo, 4000); me.ach = num(p.ach, 500); me.streak = num(p.streak, 5000);
    me.wins = num(p.wins); me.games = num(p.games);
    me.avatar = typeof p.avatar === "string" && p.avatar.length <= 8 ? p.avatar : me.avatar;
    me.seen = Date.now();
    await save(me);
    // keep a small global leaderboard (top 50 by rating) in one key
    let board = [];
    try { board = JSON.parse((await kv.get("board")) || "[]"); } catch (e) {}
    const entry = { name: me.name, elo: me.elo, avatar: me.avatar, games: me.games };
    board = board.filter(x => lc(x.name) !== lc(me.name));
    if (me.games > 0) board.push(entry);
    board.sort((a, c) => c.elo - a.elo);
    await kv.put("board", JSON.stringify(board.slice(0, 50)));
    return J({ ok: true, ...(await view()) });
  }

  const other = String(b.other || "");
  const o = NAME.test(other) ? await load(other) : null;

  if (b.op === "request") {
    if (!o) return J({ error: "no such user" }, 404);
    if (lc(o.name) === lc(me.name)) return J({ error: "that's you" }, 400);
    if (me.friends.includes(o.name)) return J({ ok: true, ...(await view()) });
    if (me.inc.includes(o.name)) { // they already asked me: accept
      me.inc = me.inc.filter(x => x !== o.name); o.out = o.out.filter(x => x !== me.name);
      me.friends.push(o.name); o.friends.push(me.name);
    } else {
      if (me.out.length >= MAX_PENDING || o.inc.length >= MAX_PENDING) return J({ error: "too many pending requests" }, 429);
      if (!me.out.includes(o.name)) me.out.push(o.name);
      if (!o.inc.includes(me.name)) o.inc.push(me.name);
    }
    if (me.friends.length > MAX_FRIENDS) return J({ error: "friend list full" }, 429);
    await Promise.all([save(me), save(o)]);
    return J({ ok: true, ...(await view()) });
  }
  if (!o) return J({ error: "no such user" }, 404);

  if (b.op === "accept") {
    if (!me.inc.includes(o.name)) return J({ error: "no request" }, 404);
    if (me.friends.length >= MAX_FRIENDS) return J({ error: "friend list full" }, 429);
    me.inc = me.inc.filter(x => x !== o.name); o.out = o.out.filter(x => x !== me.name);
    if (!me.friends.includes(o.name)) me.friends.push(o.name);
    if (!o.friends.includes(me.name)) o.friends.push(me.name);
  } else if (b.op === "decline") {
    me.inc = me.inc.filter(x => x !== o.name); o.out = o.out.filter(x => x !== me.name);
  } else if (b.op === "cancel") {
    me.out = me.out.filter(x => x !== o.name); o.inc = o.inc.filter(x => x !== me.name);
  } else if (b.op === "remove") {
    me.friends = me.friends.filter(x => x !== o.name); o.friends = o.friends.filter(x => x !== me.name);
  } else return J({ error: "unknown op" }, 400);
  await Promise.all([save(me), save(o)]);
  return J({ ok: true, ...(await view()) });
}
