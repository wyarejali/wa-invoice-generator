/**
 * Keeps the Supabase project out of the Free plan's inactivity pause.
 *
 * A Free project is paused after roughly a week of too little *database*
 * activity, and — unlike a database that sleeps and wakes — a paused project
 * stays down until somebody resumes it in the dashboard. So this writes a row
 * rather than pinging a health endpoint: an auth or status check may never
 * reach Postgres, which is the only thing the pause timer counts.
 *
 * Scheduled from `vercel.json`. Hobby crons run once a day on production
 * deployments only, which is seven times more often than this needs.
 */
export default async function handler(req, res) {
  // Vercel sends this header on cron invocations whenever CRON_SECRET is set.
  // Without it the route is merely dull rather than dangerous, but it should
  // not be something a stranger can run.
  const secret = process.env.CRON_SECRET
  if (secret && req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ ok: false, error: 'unauthorized' })
  }

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return res.status(500).json({
      ok: false,
      error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (no VITE_ prefix)',
    })
  }

  const pingedAt = new Date().toISOString()

  try {
    const response = await fetch(`${url}/rest/v1/keepalive?id=eq.1`, {
      method: 'PATCH',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ pinged_at: pingedAt }),
    })

    const body = await response.text()
    if (!response.ok) {
      // 540 is Supabase's code for a paused project: the ping is too late,
      // and only a human in the dashboard can fix it now.
      return res.status(502).json({ ok: false, status: response.status, body })
    }
    return res.status(200).json({ ok: true, pingedAt })
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message })
  }
}
