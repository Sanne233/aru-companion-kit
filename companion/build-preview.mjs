import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeStandalonePreview } from './offline-preview.mjs';
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'preview', 'Aru_Fusion_Preview.html');
writeStandalonePreview(file);
console.log('离线试用页已生成：' + file);
