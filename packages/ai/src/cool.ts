import { execFile } from 'node:child_process'
import { platform } from 'node:os'
import { sleep } from './sleep'

const run = (cmd: string, args: string[]) => new Promise<string>((ok) => execFile(cmd, args, { timeout: 4000 }, (e, out) => ok(e ? '' : out)))

/** Reads the Mac's own reports. Anything it cannot read counts as "no". */
export function roomFor(therm: string, power: string, memory: string): string {
  if (!therm) return 'its temperature could not be read'
  const speed = Number(/CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm)?.[1] ?? 100), level = Number(/thermal warning level[^\d\n]*(\d+)/i.exec(therm)?.[1] ?? 0)
  if (speed < 100 || level > 0) return 'it is already warm'
  if (!/AC Power/.test(power)) return 'it is not plugged in'
  const free = Number(/free percentage:\s*(\d+)/.exec(memory)?.[1] ?? 0)
  return free < 45 ? 'it is short of memory' : ''
}
export async function macBusy(): Promise<string> {
  if (platform() !== 'darwin') return ''
  return roomFor(...(await Promise.all([run('pmset', ['-g', 'therm']), run('pmset', ['-g', 'batt']), run('memory_pressure', ['-Q'])])))
}

let restUntil = 0, line: Promise<unknown> = Promise.resolve()
/** One local request at a time, each followed by a rest twice as long, so the computer works at most a third of the time. */
export function gently<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const mine = line.then(async () => {
    await sleep(Math.max(0, restUntil - Date.now()), signal)
    const t = Date.now()
    try { return await work() } finally { restUntil = Date.now() + Math.max(20_000, 2 * (Date.now() - t)) }
  })
  line = mine.catch(() => {})
  return mine
}
