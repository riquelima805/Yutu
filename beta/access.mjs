// All mutations run inside the authenticated server transaction.
export function accessControl({ db, one, all, run, check, rand }) {
  db.exec(`CREATE TABLE IF NOT EXISTS staff(uid TEXT PRIMARY KEY REFERENCES users(id), grantedBy TEXT NOT NULL REFERENCES users(id), at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS privacy_requests(id TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL,status TEXT NOT NULL,at INTEGER NOT NULL,updated INTEGER NOT NULL,answer TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS active_request ON privacy_requests(uid,kind) WHERE status IN ('open','review');
 CREATE INDEX IF NOT EXISTS personal_requests ON privacy_requests(uid,at);
 CREATE TABLE IF NOT EXISTS reviewers(ref TEXT PRIMARY KEY REFERENCES privacy_requests(id), reviewer TEXT NOT NULL REFERENCES users(id));
 CREATE TABLE IF NOT EXISTS privacy_events(seq INTEGER PRIMARY KEY,ref TEXT NOT NULL REFERENCES privacy_requests(id),kind TEXT NOT NULL,at INTEGER NOT NULL,body TEXT);
 CREATE INDEX IF NOT EXISTS protocol_history ON privacy_events(ref,seq);
 CREATE TABLE IF NOT EXISTS privacy_links(notice INTEGER PRIMARY KEY REFERENCES notices(id) ON DELETE CASCADE,ref TEXT NOT NULL REFERENCES privacy_requests(id));
 CREATE TABLE IF NOT EXISTS privacy_handoffs(seq INTEGER PRIMARY KEY,ref TEXT NOT NULL REFERENCES privacy_requests(id),sender TEXT NOT NULL REFERENCES users(id),recipient TEXT NOT NULL REFERENCES users(id),at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS support_rate ON audit(actor,action,at);
 INSERT INTO privacy_events(ref,kind,at,body)
 SELECT id,status,updated,answer FROM privacy_requests r WHERE NOT EXISTS(SELECT 1 FROM privacy_events WHERE ref=r.id);`);
  function isStaff(uid) {
    return !!one("SELECT 1 FROM staff WHERE uid=?", uid);
  }
  function history(id) {
    return all(
      "SELECT kind,at,body FROM privacy_events WHERE ref=? ORDER BY seq",
      id,
    );
  }
  function personal(uid) {
    return all(
      "SELECT id,kind,status,at,updated,answer FROM privacy_requests WHERE uid=? ORDER BY at DESC",
      uid,
    ).map((r) => ({ ...r, history: history(r.id) }));
  }
  function detail(u, p) {
    check(p.expectedUser === u.id, 403);
    let id = p.id;
    if (p.notice !== undefined) {
      check(Number.isSafeInteger(p.notice), 400);
      id = one(
        "SELECT ref FROM privacy_links l JOIN notices n ON n.id=l.notice WHERE n.id=? AND n.uid=?",
        p.notice,
        u.id,
      )?.ref;
    }
    check(typeof id === "string", 403);
    const r = one(
      "SELECT r.id,r.uid,r.kind,r.status,r.at,r.updated,v.reviewer FROM privacy_requests r LEFT JOIN reviewers v ON v.ref=r.id WHERE r.id=?",
      id,
    );
    check(r, 403);
    const mine = r.uid !== u.id;
    check(
      !mine || (u.admin === 1 && r.status === "review" && r.reviewer === u.id),
      403,
    );
    const candidates = mine
      ? all(
          "SELECT id,name FROM users JOIN verified ON verified.uid=users.id WHERE admin=1 AND id NOT IN (?,?) ORDER BY name,id",
          u.id,
          r.uid,
        )
      : [];
    const version = one(
      "SELECT count(*) n FROM privacy_events WHERE ref=?",
      id,
    ).n;
    if (p.version === version) return { unchanged: true, candidates };
    return {
      id,
      kind: r.kind,
      status: r.status,
      at: r.at,
      updated: r.updated,
      mine,
      assigned: mine,
      history: history(id),
      candidates,
    };
  }
  function notify(uid, kind, ref, at) {
    const result = run(
      "INSERT INTO notices(uid,kind,title,at) VALUES(?,?,?,?)",
      uid,
      kind,
      "#" + ref.slice(-8),
      at,
    );
    run("INSERT INTO privacy_links VALUES(?,?)", result.lastInsertRowid, ref);
  }
  const waitingFlag =
    "(SELECT kind FROM privacy_events WHERE ref=r.id AND kind NOT IN ('review','transferred') ORDER BY seq DESC LIMIT 1)='question' AS waiting";
  function view(u, page = 0, personalPage = 0) {
    check(Number.isSafeInteger(personalPage) && personalPage >= 0, 400);
    const requestTotal = one(
      "SELECT count(*) n FROM privacy_requests WHERE uid=?",
      u.id,
    ).n;
    const requestPage = Math.min(
      personalPage,
      Math.max(0, Math.ceil(requestTotal / 5) - 1),
    );
    const summary = {
      requestPage,
      requestTotal,
      activeKinds: all(
        "SELECT kind FROM privacy_requests WHERE uid=? AND status IN ('open','review')",
        u.id,
      ).map((r) => r.kind),
      requests: all(
        "SELECT id,kind,status,at,updated," +
          waitingFlag +
          " FROM privacy_requests r WHERE uid=? ORDER BY at DESC,rowid DESC LIMIT 5 OFFSET ?",
        u.id,
        requestPage * 5,
      ),
    };
    if (u.admin !== 1) return summary;
    check(Number.isSafeInteger(page) && page >= 0, 400);
    const where =
      " FROM privacy_requests r WHERE status IN ('open','review') AND uid<>?";
    const total = one("SELECT count(*) n" + where, u.id).n;
    const current = Math.min(page, Math.max(0, Math.ceil(total / 5) - 1));
    const privacyQueue = all(
      "SELECT id,kind,status,at,updated," +
        waitingFlag +
        ",(SELECT reviewer FROM reviewers JOIN users ON users.id=reviewer WHERE ref=r.id AND users.admin=1) reviewer" +
        where +
        " ORDER BY at,id LIMIT 5 OFFSET ?",
      u.id,
      current * 5,
    ).map(({ reviewer, ...r }) => ({
      ...r,
      assigned: !!reviewer,
      mine: reviewer === u.id,
    }));
    return {
      ...summary,
      privacyQueue,
      queuePage: current,
      queueTotal: total,
      team: all(
        "SELECT uid,name,at FROM staff JOIN users ON users.id=staff.uid ORDER BY at DESC",
      ),
    };
  }
  function act(u, a, p) {
    check(p.expectedUser === u.id, 403);
    if (a !== "privacyrequest") check(typeof p.id === "string", 400);
    let body = null,
      ref = p.id,
      target,
      notice;
    const now = Date.now();
    if (a === "grantstaff" || a === "revokestaff") {
      check(u.admin === 1 && ref !== u.id, 403);
      if (a === "grantstaff") {
        check(typeof p.email === "string", 400);
        check(
          one(
            "SELECT 1 FROM users JOIN verified ON verified.uid=users.id WHERE id=? AND email=? AND admin=0",
            ref,
            p.email.trim().toLowerCase(),
          ) && !isStaff(ref),
        );
        run("INSERT INTO staff VALUES(?,?,?)", ref, u.id, now);
      } else check(run("DELETE FROM staff WHERE uid=?", ref).changes === 1);
      target = ref;
      notice = a;
    } else if (a === "privacyrequest") {
      check(["access", "correct", "erase"].includes(p.kind), 400);
      check(
        !one(
          "SELECT 1 FROM privacy_requests WHERE uid=? AND kind=? AND status IN ('open','review')",
          u.id,
          p.kind,
        ),
      );
      ref = rand();
      target = u.id;
      notice = "privacy_open";
      run(
        "INSERT INTO privacy_requests VALUES(?,?,?,'open',?,?,NULL)",
        ref,
        target,
        p.kind,
        now,
        now,
      );
    } else {
      const r = one("SELECT uid,status FROM privacy_requests WHERE id=?", ref);
      let status,
        answer = null;
      if (a === "withdrawprivacy") {
        check(r?.uid === u.id, 403);
        check(r.status === "open");
        status = "withdrawn";
      } else {
        const ownerReply = a === "clarifyprivacy";
        check(
          r && (ownerReply ? r.uid === u.id : u.admin === 1 && r.uid !== u.id),
          403,
        );
        const events = history(ref);
        const waiting =
          events
            .filter((e) => !["review", "transferred"].includes(e.kind))
            .at(-1)?.kind === "question";
        const assigned = one(
          "SELECT reviewer FROM reviewers JOIN users ON users.id=reviewer WHERE ref=? AND users.admin=1",
          ref,
        );
        if (a === "transferprivacy") {
          check(assigned?.reviewer === u.id, 403);
          check(r.status === "review" && p.version === events.length);
          check(
            typeof p.recipient === "string" &&
              p.recipient !== u.id &&
              p.recipient !== r.uid &&
              one(
                "SELECT 1 FROM users JOIN verified ON verified.uid=users.id WHERE admin=1 AND id=?",
                p.recipient,
              ),
            403,
          );
          run("UPDATE reviewers SET reviewer=? WHERE ref=?", p.recipient, ref);
          run(
            "INSERT INTO privacy_handoffs(ref,sender,recipient,at) VALUES(?,?,?,?)",
            ref,
            u.id,
            p.recipient,
            now,
          );
          notify(p.recipient, "privacy_assigned", ref, now);
          notice = "privacy_transferred";
          status = "review";
        } else if (!ownerReply && p.status === "review") {
          check(["open", "review"].includes(r.status) && !assigned);
          run("INSERT OR REPLACE INTO reviewers VALUES(?,?)", ref, u.id);
          status = "review";
        } else {
          check(r.status === "review");
          check(ownerReply || assigned?.reviewer === u.id, 403);
          check(
            ownerReply
              ? waiting
              : !waiting && ["question", "replied"].includes(p.status),
          );
          check(p.version === events.length);
          check(
            typeof p.answer === "string" &&
              p.answer.trim().length >= 10 &&
              p.answer.length <= 240,
            400,
          );
          body = p.answer.trim();
          status = "review";
          if (ownerReply) notice = "privacy_clarified";
          else if (p.status === "question") notice = "privacy_question";
          else {
            status = "replied";
            answer = body;
          }
        }
      }
      run(
        "UPDATE privacy_requests SET status=?,updated=?,answer=? WHERE id=?",
        status,
        now,
        answer,
        ref,
      );
      target = r.uid;
      notice ??= "privacy_" + status;
    }
    if (notice.startsWith("privacy_"))
      run(
        "INSERT INTO privacy_events(ref,kind,at,body) VALUES(?,?,?,?)",
        ref,
        notice.slice(8),
        now,
        body,
      );
    run("INSERT INTO audit VALUES(?,?,?,?)", u.id, notice, ref, now);
    if (notice.startsWith("privacy_")) notify(target, notice, ref, now);
    else
      run(
        "INSERT INTO notices(uid,kind,title,at) VALUES(?,?,?,?)",
        target,
        notice,
        "Yutu",
        now,
      );
    return { id: ref };
  }
  return { act, detail, view, isStaff, personal };
}
