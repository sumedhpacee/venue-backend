import pg from "pg";

/**
 * Mimics the neon() tagged-template interface (a lazy, thenable query that
 * resolves to a plain rows array, plus `.transaction([...])`) using `pg`'s
 * Pool. Only used when DATABASE_URL isn't a Neon host — see db.js. Queries
 * stay lazy (not executed until awaited, or until handed to `.transaction`)
 * so `sql.transaction([q1, q2])` can run each one inside a single BEGIN/COMMIT
 * without q1 having already run against the pool on its own connection.
 */
export function createPgSql(connectionString) {
  const { Pool } = pg;
  const pool = new Pool({ connectionString });

  // A value produced by a nested sql`...` call (used for conditionally
  // composed query fragments, e.g. `${cond ? sql`AND x = ${y}` : sql``}`)
  // is itself a lazy query object with .text/.params — it must be spliced
  // into the parent's SQL text and its own params appended, not bound as a
  // single parameter. Neon's real neon() driver supports this composition
  // natively; this local/test-only pg-backed shim has to do it explicitly.
  const isFragment = (value) =>
    value !== null &&
    typeof value === "object" &&
    typeof value.text === "string" &&
    Array.isArray(value.params);

  const buildQuery = (strings, values) => {
    let text = strings[0];
    const params = [];
    values.forEach((value, i) => {
      if (isFragment(value)) {
        // Re-number the fragment's own placeholders ($1, $2, ...) to continue
        // from the parent's current param count, then append its params.
        const offset = params.length;
        text += value.text.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + offset}`);
        params.push(...value.params);
      } else {
        params.push(value);
        text += `$${params.length}`;
      }
      text += strings[i + 1];
    });
    return { text, params };
  };

  const sql = (strings, ...values) => {
    const { text, params } = buildQuery(strings, values);
    return {
      text,
      params,
      then(resolve, reject) {
        pool
          .query(text, params)
          .then((result) => resolve(result.rows))
          .catch(reject);
      },
    };
  };

  sql.transaction = async (queries) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const results = [];
      for (const query of queries) {
        const result = await client.query(query.text, query.params);
        results.push(result.rows);
      }
      await client.query("COMMIT");
      return results;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  };

  sql.end = () => pool.end();

  return sql;
}
