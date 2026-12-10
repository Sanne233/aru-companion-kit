import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export function readJSON(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return structuredClone(fallback); throw new Error('无法读取 ' + file + '：' + e.message); }
}
export function atomicJSON(file, value) {
  return atomicText(file, JSON.stringify(value, null, 2) + '\n');
}
export function atomicText(file, value) {
  const dir = dirname(file); mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700);
  const temp = file + '.' + process.pid + '.' + randomUUID() + '.tmp';
  let fd;
  try {
    fd = openSync(temp, 'wx', 0o600);
    writeFileSync(fd, value); fsyncSync(fd); closeSync(fd); fd = undefined;
    renameSync(temp, file); chmodSync(file, 0o600);
    if (process.platform !== 'win32') {
      const d = openSync(dir, 'r'); try { fsyncSync(d); } finally { closeSync(d); }
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(temp)) unlinkSync(temp);
  }
}
export class StateStore {
  #tail = Promise.resolve();
  constructor(file, factory, validate = v => v) {
    this.file = file; this.validate = validate;
    const existing = readJSON(file);
    this.value = validate(existing ?? factory());
    if (!existing) atomicJSON(file, this.value);
  }
  read() { return structuredClone(this.value); }
  update(mutator) {
    const job = this.#tail.then(async () => {
      const next = this.validate((await mutator(this.read())) ?? this.read());
      atomicJSON(this.file, next); this.value = next; return this.read();
    });
    this.#tail = job.catch(() => {}); return job;
  }
  async idle() { await this.#tail; }
}
export function acquireLock(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 }); chmodSync(directory, 0o700);
  const file = join(directory, 'runtime.lock');
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(file, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() })); closeSync(fd);
      return () => { try { if (readJSON(file)?.pid === process.pid) unlinkSync(file); } catch {} };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const old = readJSON(file);
      if (!Number.isSafeInteger(old?.pid) || old.pid < 1) throw new Error('锁文件损坏，请检查：' + file);
      try { process.kill(old.pid, 0); throw new Error('融合伴侣已经运行（PID ' + old.pid + '）'); }
      catch (err) { if (err.code !== 'ESRCH') throw err; unlinkSync(file); }
    }
  }
  throw new Error('无法取得运行锁');
}
