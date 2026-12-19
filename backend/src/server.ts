import { app } from './app';
import { env } from './config/env';
import { pool } from './db/pool';
import { startBackgroundJobs } from './jobs/scheduler';

async function start(){
  const backgroundJobs=await startBackgroundJobs();
  const server=app.listen(env.port,()=>process.stdout.write(`API listening on port ${env.port}\n`));
  const shutdown=async()=>{
    server.close();
    backgroundJobs.close();
    try { await pool.end(); } catch {}
    process.exit(0);
  };
  process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
}
start().catch(async error=>{
  console.error('API startup failed:', error instanceof Error ? error.message : 'unknown error');
  try { await pool.end(); } catch {}
  process.exitCode=1;
});
