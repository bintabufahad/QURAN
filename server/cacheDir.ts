import fs from 'fs';
import os from 'os';
import path from 'path';

let resolvedBaseCacheDir: string | null = null;

function resolveBaseCacheDir(): string {
  if (resolvedBaseCacheDir) return resolvedBaseCacheDir;

  if (process.env.CACHE_DIR) {
    resolvedBaseCacheDir = path.resolve(process.env.CACHE_DIR);
    return resolvedBaseCacheDir;
  }

  // Serverless platforms (e.g. Vercel / AWS Lambda) have read-only cwd (/var/task); use /tmp
  if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const localCache = path.resolve(process.cwd(), '.cache');
    try {
      fs.mkdirSync(localCache, { recursive: true });
      fs.accessSync(localCache, fs.constants.W_OK);
      resolvedBaseCacheDir = localCache;
      return resolvedBaseCacheDir;
    } catch {
      // Fall through to os.tmpdir()
    }
  }

  resolvedBaseCacheDir = path.join(os.tmpdir(), 'bayan-al-mushaf-cache');
  return resolvedBaseCacheDir;
}

export function getCacheDir(...subpaths: string[]): string {
  const dir = path.join(resolveBaseCacheDir(), ...subpaths);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}
