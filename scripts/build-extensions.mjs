import { cp, mkdir, rm, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const outputRoot = path.join(root, 'dist', 'extensions')
const commonFiles = ['monitor-core.js', 'sidepanel.html', 'sidepanel.css', 'sidepanel.js']

await rm(outputRoot, { recursive: true, force: true })
await mkdir(outputRoot, { recursive: true })

for (const browser of ['chrome', 'firefox']) {
  const source = path.join(root, 'extensions', browser)
  const destination = path.join(outputRoot, browser)
  await cp(source, destination, { recursive: true })
  for (const filename of commonFiles) {
    await copyFile(path.join(root, 'extensions', 'common', filename), path.join(destination, filename))
  }

  const archive = path.join(outputRoot, `${browser}-web-watchtower.zip`)
  if (process.platform === 'win32') {
    execFileSync('powershell', [
      '-NoProfile', '-Command',
      `Compress-Archive -Path '${destination}\\*' -DestinationPath '${archive}' -Force`,
    ], { stdio: 'inherit' })
  } else {
    execFileSync('sh', ['-c', `cd '${destination}' && zip -qr '${archive}' .`], { stdio: 'inherit' })
  }
  console.log(`built ${browser}: ${path.relative(root, destination)}`)
}
