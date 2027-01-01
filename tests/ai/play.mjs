// node tests/ai/play.mjs <folder>: see botti-play.ts. What it needs is bundled once and again when a file of src/ changed.
import { mkdirSync, statSync, readdirSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..'), out = join(tmpdir(), `botti-play-${createHash('sha1').update(root).digest('hex').slice(0, 10)}`), made = join(out, 'play.mjs')
const newest = folder => Math.max(...readdirSync(folder, { recursive: true, withFileTypes: true }).filter(file => file.isFile()).map(file => statSync(join(file.parentPath, file.name)).mtimeMs))
mkdirSync(out, { recursive: true })
if (!existsSync(made) || statSync(made).mtimeMs < Math.max(newest(join(root, 'src')), newest(here), statSync(join(root, 'tests/e2e/botti-data.ts')).mtimeMs)) {
  await build({ entryPoints: [join(here, 'botti-play.ts')], outfile: made, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
}
process.exit(spawnSync(process.execPath, [made, ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1)
