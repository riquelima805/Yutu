// Support projections only expose internal status, value, timestamps and a short reference.
export function support({
  personal,
  isStaff,
  db,
  run,
  all,
  check,

  mode,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS job_checks(
 seq INTEGER PRIMARY KEY,job TEXT NOT NULL REFERENCES jobs(id),origin TEXT NOT NULL,
 operation TEXT NOT NULL,result TEXT NOT NULL,at INTEGER NOT NULL,finished INTEGER);
 CREATE INDEX IF NOT EXISTS job_check_order ON job_checks(job,seq);
 CREATE INDEX IF NOT EXISTS job_time ON jobs(at);
 CREATE TRIGGER IF NOT EXISTS limit_job_checks AFTER INSERT ON job_checks BEGIN
 DELETE FROM job_checks WHERE job=NEW.job AND seq <= (SELECT seq FROM job_checks WHERE job=NEW.job ORDER BY seq DESC LIMIT 1 OFFSET 100);
 END;
 CREATE TRIGGER IF NOT EXISTS job_end AFTER UPDATE OF state ON jobs
 WHEN NEW.state<>OLD.state AND NEW.state IN ('done','failed') BEGIN
 INSERT INTO job_checks(job,origin,operation,result,at,finished)
 VALUES(NEW.id,'server','settle',NEW.state,unixepoch('subsec')*1000,unixepoch('subsec')*1000);
 END;`);
  function begin(job, origin, operation) {
    return run(
      "INSERT INTO job_checks(job,origin,operation,result,at) VALUES(?,?,?,'unknown',?)",
      job,
      origin,
      operation,
      Date.now(),
    ).lastInsertRowid;
  }
  function finish(seq, result) {
    run(
      "UPDATE job_checks SET result=?,finished=? WHERE seq=?",
      result,
      Date.now(),
      seq,
    );
  }
  const operations = `SELECT j.id,j.at,j.kind,j.amount,j.state,'BRL' asset,coalesce(p.issue,0) issue,
 CASE WHEN p.id IS NOT NULL THEN 'efi' ELSE 'ledger' END channel
 FROM jobs j LEFT JOIN pixmeta p USING(id)
 UNION ALL
 SELECT id,created,'deposit',cents,
 CASE WHEN stage='done' THEN 'done' WHEN stage='closed' THEN 'failed' ELSE 'pending' END,
 'BRL',CASE WHEN pending IS NOT NULL THEN 1 ELSE 0 END,
 CASE WHEN stage IN ('pods_wait','pix') THEN 'awaitingPayment'
 WHEN stage IN ('treasury','sent') THEN 'delivery'
 WHEN stage='done' THEN 'delivered'
 WHEN stage='closed' THEN 'closedDeposit'
 ELSE 'processingDeposit' END
 FROM topups WHERE cents>0`;
  function search(
    u,
    { expectedUser, suffix = "", kind = "", state = "", page = 0 },
  ) {
    check(
      u.admin === 1 || (expectedUser === u.id && isStaff(u.id) && !!suffix),
      403,
    );
    check(
      typeof suffix === "string" &&
        (!suffix || /^[a-f0-9-]{8}$/i.test(suffix)) &&
        Number.isInteger(page) &&
        page >= 0 &&
        page <= 100000,
      400,
    );
    check(
      [
        "",
        "deposit",
        "withdraw",
        "pay",
        "refund",
        "release",
        "transfer",
      ].includes(kind) &&
        ["", "done", "failed", "pending", "issue"].includes(state),
      400,
    );
    check(
      db
        .prepare(
          "SELECT count(*) n FROM audit WHERE actor=? AND action='support' AND at>?",
        )
        .get(u.id, Date.now() - 60000).n < 20,
      429,
    );
    const ambiguous =
      !!suffix &&
      all(
        "SELECT 1 FROM (" +
          operations +
          ") WHERE lower(substr(id,-8))=? LIMIT 2",
        suffix.toLowerCase(),
      ).length > 1;
    const items = all(
      `SELECT * FROM (${operations}) WHERE (?='' OR lower(substr(id,-8))=?) AND (?='' OR kind=?)
 AND (?='' OR state=? OR (?='issue' AND issue=1 AND state='pending'))
 ORDER BY at DESC,id DESC,channel LIMIT 11 OFFSET ?`,
      suffix,
      suffix.toLowerCase(),
      kind,
      kind,
      state,
      state,
      state,
      page * 10,
    );
    run(
      "INSERT INTO audit VALUES(?,?,?,?)",
      u.id,
      "support",
      suffix.toLowerCase(),
      Date.now(),
    );
    return {
      ambiguous,
      more: items.length > 10,
      page,
      items: items.slice(0, 10).map(({ id, ...row }) => {
        const history = !["ledger", "efi"].includes(row.channel)
          ? []
          : all(
              "SELECT origin,operation,result,at,finished FROM job_checks WHERE job=? ORDER BY seq DESC LIMIT 21",
              id,
            );
        const settled = history.find((h) => h.operation === "settle");
        return {
          ...row,
          suffix: id.slice(-8),
          history: history.slice(0, 20),
          older: history.length > 20,
          late: !!(
            row.kind === "deposit" &&
            settled?.result === "done" &&
            settled.at >= row.at + 1800000
          ),
        };
      }),
    };
  }
  function exportData(u) {
    run(
      "INSERT INTO audit VALUES(?,?,?,?)",
      u.id,
      "exportdata",
      "",
      Date.now(),
    );
    return {
      privacy: personal(u.id).map(({ id, ...r }) => ({
        ...r,
        reference: id.slice(-8),
      })),
      generatedAt: new Date().toISOString(),
      mode,
      account: {
        name: u.name,
        email: u.email,
        business: u.business,
        partner: u.partner,
        terms: u.terms,
        accepted: u.accepted,
      },
      favorites: all(
        "SELECT t.title FROM favorites f JOIN tours t ON f.tour=t.id WHERE f.uid=?",
        u.id,
      ),
      purchases: all(
        "SELECT substr(b.id,-8) reference,b.title,b.starts,b.state,b.amount brlCents,r.score FROM bookings b LEFT JOIN ratings r ON b.id=r.ref WHERE b.buyer=? AND NOT EXISTS(SELECT 1 FROM chains c WHERE c.ref=b.id) ORDER BY b.starts DESC",
        u.id,
      ),
      entries: all(
        "SELECT kind,at,amount brlCents,substr(ref,-8) reference FROM ledger WHERE uid=? ORDER BY rowid DESC",
        u.id,
      ),
      transfers: all(
        "select created as at,substr(id,-8) reference,kind,units,state from sends where uid=? order by rowid desc",
        u.id,
      ),
      units: { BRL: "centavos", USDCx: "milionésimos", time: "Unix ms" },
    };
  }
  return { begin, finish, search, exportData };
}
