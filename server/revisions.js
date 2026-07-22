// Design revision history: one snapshot per meaningful change, deduplicated
// against the latest revision and capped per design.
import { pool } from './db.js'

const CAP = 100

// JSONB round-trips reorder object keys, so compare canonically.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

export async function recordRevision(designId, name, data, source) {
  const { rows } = await pool.query(
    'SELECT data FROM design_revisions WHERE design_id = $1 ORDER BY id DESC LIMIT 1',
    [designId]
  )
  if (rows[0] && stable(rows[0].data) === stable(data)) return null
  const payload = JSON.stringify(data)

  const ins = await pool.query(
    'INSERT INTO design_revisions (design_id, name, data, source) VALUES ($1, $2, $3, $4) RETURNING id',
    [designId, name, payload, source]
  )
  await pool.query(
    `DELETE FROM design_revisions
     WHERE design_id = $1
       AND id NOT IN (SELECT id FROM design_revisions WHERE design_id = $1 ORDER BY id DESC LIMIT $2)`,
    [designId, CAP]
  )
  return ins.rows[0].id
}
