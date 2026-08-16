const pg = require('postgres');
(async () => {
  const sql = pg(process.env.DATABASE_URL, { max: 1 });
  try {
    const rows = await sql`
      select id, ticket_number, status, queue_id, user_id, created_at
      from tickets where id = '8368a40e-5be1-4a39-ad50-403d432679f7'`;
    console.log(JSON.stringify(rows, null, 2));
    const recent = await sql`
      select id, ticket_number, status, queue_id, created_at
      from tickets order by created_at desc limit 6`;
    console.log('RECENT:', JSON.stringify(recent));
  } finally {
    await sql.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
