select cron.alter_job(
  job_id := 1,
  schedule := '*/5 * * * *',
  command := $$
    select net.http_post(
      url := 'https://tepryvvztzkohnwosyji.supabase.co/functions/v1/sync-prices',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('mode', 'full'),
      timeout_milliseconds := 120000
    );
  $$,
  active := true
);
