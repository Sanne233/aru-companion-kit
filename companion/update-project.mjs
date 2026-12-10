import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import { atomicJSON, atomicText, readJSON } from './storage.mjs';
import { assertProjectCopy } from './relocate-project.mjs';

const PROFILE_FILES = ['config.json', 'state.json', 'five-dimension-migration.json'];

export async function updateProject({ source, destination, home, service, copy = cpSync, preflight = async () => {}, log = console.log }) {
  source = resolve(source); destination = resolve(destination); home = resolve(home);
  const current = readJSON(join(home, 'state.json'));
  if (source === destination && current?.schemaVersion === 3 && Object.keys(current.drives || {}).length === 5) {
    await service.verify(destination); return { alreadyUpdated: true, destination };
  }
  if (source === destination || source.startsWith(destination + sep) || destination.startsWith(source + sep)) throw new Error('请从下载的升级项目运行此文件；正式目录内可用 Connect_Aru.command 重启。');
  if (!existsSync(join(destination, 'companion/aru-companion.mjs'))) throw new Error('没有找到 Aru Workspace 内的正式项目，没有覆盖文件。');
  const entryFile = join(home, 'service-entry.mjs'), oldEntry = readFileSync(entryFile, 'utf8');
  if (!oldEntry.includes(pathToFileURL(join(destination, 'companion/aru-companion.mjs')).href)) throw new Error('后台尚未绑定这个正式目录，请先完成迁移。');
  await preflight(destination);
  const id = randomUUID(), stage = join(dirname(destination), '.aru-fusion-update-' + id);
  const backupProject = destination + '.before-five-' + id;
  try {
    copy(source, stage, { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true, verbatimSymlinks: true });
    assertProjectCopy(source, stage);
  } catch (error) { if (existsSync(stage)) rmSync(stage, { recursive: true, force: true }); throw error; }
  const profileBackup = join(home, 'update-backups', id), originals = new Map();
  let stopped = false, replaced = false;
  const record = { id, destination, source, backupProject, profileBackup, version: '0.2.0-preview', at: Date.now(), status: 'prepared' };
  try {
    await service.stop(); stopped = true;
    for (const file of PROFILE_FILES) {
      const value = readJSON(join(home, file)); originals.set(file, value);
      if (value !== null) atomicJSON(join(profileBackup, file), value);
    }
    atomicText(join(profileBackup, 'service-entry.mjs'), oldEntry);
    atomicJSON(join(home, 'project-update.json'), record);
    renameSync(destination, backupProject);
    try { renameSync(stage, destination); replaced = true; }
    catch (error) { renameSync(backupProject, destination); throw error; }
    await service.start(); stopped = false;
    await service.verify(destination);
    atomicJSON(join(home, 'project-update.json'), { ...record, status: 'committed', verifiedAt: Date.now() });
    log('五维版已在 Aru Workspace 运行，原代码和状态备份均保留。');
    return { destination, backupProject, profileBackup, alreadyUpdated: false };
  } catch (error) {
    try {
      if (!stopped) { await service.stop(); stopped = true; }
      if (replaced) {
        renameSync(destination, destination + '.failed-' + id);
        renameSync(backupProject, destination);
      }
      for (const [file, value] of originals) {
        if (value === null) rmSync(join(home, file), { force: true });
        else atomicJSON(join(home, file), value);
      }
      atomicText(entryFile, oldEntry);
      await service.start(); stopped = false;
      atomicJSON(join(home, 'project-update.json'), { ...record, status: 'rolled-back' });
    } catch { throw new Error('升级未确认，原代码和数据备份均保留，请保留目录并检查后台状态。'); }
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
    throw new Error('新版未通过运行验证，已恢复原代码和情绪数据；未修改配对、口令或模型密钥。');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== 'darwin') throw new Error('此升级入口适用于当前 Mac。');
    const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const destination = join(homedir(), 'Aru Workspace', 'aru-companion-kit');
    const home = resolve(process.env.ARU_COMPANION_HOME || join(homedir(), '.aru-companion-fusion'));
    const domain = 'gui/' + process.getuid(), plist = join(homedir(), 'Library/LaunchAgents/local.aru-companion-fusion.plist');
    if (!existsSync(plist)) throw new Error('没有找到融合版开机服务。');
    await updateProject({ source, destination, home,
      preflight: async target => {
        if (existsSync(join(target, '.git')) && execFileSync('git', ['--no-optional-locks', 'status', '--porcelain'], { cwd: target, encoding: 'utf8' }).trim()) throw new Error('正式项目含未提交的代码改动，没有覆盖。请先保留这些改动。');
      },
      service: {
        stop: async () => {
          try { execFileSync('launchctl', ['print', domain + '/local.aru-companion-fusion'], { stdio: 'ignore' }); } catch { return; }
          execFileSync('launchctl', ['bootout', domain, plist], { stdio: 'inherit' });
        },
        start: async () => { execFileSync('launchctl', ['bootstrap', domain, plist], { stdio: 'inherit' }); },
        verify: async target => {
          execFileSync(process.execPath, [join(target, 'companion/aru-companion.mjs'), 'connect', '--home', home], { stdio: 'inherit', timeout: 60000 });
          const state = readJSON(join(home, 'state.json'));
          if (state?.schemaVersion !== 3 || Object.keys(state.drives || {}).length !== 5) throw new Error('未确认到五维状态。');
        },
      },
    });
    console.log('完成。请刷新网页；当前角色、五项原值和自定义门槛都已保留。');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
