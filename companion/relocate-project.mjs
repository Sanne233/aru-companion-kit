import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import { atomicJSON, atomicText, readJSON } from './storage.mjs';

export function projectManifest(root) {
  const files = {};
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name), name = relative(root, path);
      if (entry.isDirectory()) visit(path);
      else if (entry.isSymbolicLink()) {
        const target = readlinkSync(path), targetPath = resolve(dirname(path), target);
        if (isAbsolute(target) && (targetPath === root || targetPath.startsWith(root + sep))) throw new Error('项目含指向原目录的绝对链接，暂不迁移。');
        files[name] = { link: target };
      } else files[name] = { sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), mode: lstatSync(path).mode & 0o777 };
    }
  }
  visit(root); return files;
}
export function assertProjectCopy(source, destination) {
  const before = projectManifest(source), after = projectManifest(destination);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('迁移副本校验失败，后台仍使用原位置。');
  return Object.keys(before).length;
}

export async function relocateProject({ source, destination, home, service, copy = cpSync, log = console.log }) {
  source = resolve(source); destination = resolve(destination); home = resolve(home);
  if (source === destination || source.startsWith(destination + sep) || destination.startsWith(source + sep)) throw new Error('新旧项目目录必须相互独立。');
  const entry = join(home, 'service-entry.mjs'), record = join(home, 'project-relocation.json');
  const newEntry = 'import { startCompanion } from ' + JSON.stringify(pathToFileURL(join(destination, 'companion/aru-companion.mjs')).href) + ';\nawait startCompanion({ home: ' + JSON.stringify(home) + ' });\n';
  const previous = readJSON(record);
  if (previous?.status === 'committed' && previous.destination === destination && existsSync(entry) && readFileSync(entry, 'utf8') === newEntry) {
    await service.verify(destination); return { destination, alreadyMoved: true };
  }
  if (!existsSync(join(source, 'companion/aru-companion.mjs')) || !existsSync(join(source, 'package.json'))) throw new Error('没有找到完整的源项目。');
  if (!existsSync(entry)) throw new Error('没有找到当前后台服务入口，没有移动文件。');
  if (existsSync(destination)) throw new Error('目标目录已存在；为保留其中的文件，没有覆盖。');
  const oldEntry = readFileSync(entry, 'utf8');
  const stage = join(dirname(destination), '.aru-fusion-transfer-' + randomUUID());
  mkdirSync(dirname(destination), { recursive: true });
  let fileCount;
  try {
    copy(source, stage, { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true, verbatimSymlinks: true });
    fileCount = assertProjectCopy(source, stage);
    renameSync(stage, destination);
  } catch (error) { if (existsSync(stage)) rmSync(stage, { recursive: true, force: true }); throw error; }
  log('项目和 Git 记录已复制并校验：' + destination);
  atomicText(join(home, 'service-entry.before-relocation.mjs'), oldEntry);
  const transaction = { source, destination, fileCount, at: Date.now(), status: 'prepared' };
  atomicJSON(record, transaction);
  let stopped = false;
  try {
    await service.stop(); stopped = true;
    atomicText(entry, newEntry);
    await service.start(); stopped = false;
    await service.verify(destination);
    atomicJSON(record, { ...transaction, status: 'committed', verifiedAt: Date.now() });
    log('后台已从 Aru Workspace 启动；原位置保留为迁移备份，可以随 Codex 记录一起清理。');
    return { destination, fileCount, alreadyMoved: false };
  } catch (error) {
    try {
      if (!stopped) await service.stop();
      atomicText(entry, oldEntry); await service.start();
      atomicJSON(record, { ...transaction, status: 'rolled-back' });
    } catch { throw new Error('迁移未确认，原项目与入口备份均保留。请使用原位置的 Connect_Aru.command 恢复后台。'); }
    throw new Error('新位置未通过运行验证，后台已恢复原位置。新副本保留在 Aru Workspace，未覆盖其他文件。');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== 'darwin') throw new Error('此一键迁移入口用于当前 Mac。');
    const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const destination = join(homedir(), 'Aru Workspace', 'aru-companion-kit');
    const home = resolve(process.env.ARU_COMPANION_HOME || join(homedir(), '.aru-companion-fusion'));
    const domain = 'gui/' + process.getuid(), plist = join(homedir(), 'Library/LaunchAgents/local.aru-companion-fusion.plist');
    if (!existsSync(plist)) throw new Error('没有找到融合版开机服务，没有移动文件。');
    await relocateProject({ source, destination, home, service: {
      stop: async () => {
        try { execFileSync('launchctl', ['print', domain + '/local.aru-companion-fusion'], { stdio: 'ignore' }); }
        catch { return; }
        execFileSync('launchctl', ['bootout', domain, plist], { stdio: 'inherit' });
      },
      start: async () => { execFileSync('launchctl', ['bootstrap', domain, plist], { stdio: 'inherit' }); },
      verify: async target => {
        execFileSync(process.execPath, [join(target, 'companion/aru-companion.mjs'), 'connect', '--home', home], { stdio: 'inherit', timeout: 60000 });
      },
    } });
    console.log('以后修复、设置和更新都在：' + destination);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
