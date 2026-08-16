require('dotenv').config();
const sql = require('postgres')(process.env.DATABASE_URL, { connect_timeout: 10 });
(async () => {
  const tok = await sql`select raw_app_meta_data->>'role' as r from auth.users limit 1`;
  console.log('role col exists');
  await sql.end();
})().catch((e) => { console.error('schema note:', e.message); process.exit(1); });
