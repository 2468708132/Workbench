import { promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * 原子文件读写。
 *
 * 写入走「同目录临时文件 + rename」，rename 在同一分区上是原子操作，
 * 断电或崩溃不会留下半个 JSON 文件。
 */

export type ReadJsonResult =
  | { status: 'ok'; value: unknown }
  | { status: 'missing' }
  | { status: 'invalid' }

export async function writeTextAtomic(file: string, text: string): Promise<void> {
  const directory = dirname(file)
  await fs.mkdir(directory, { recursive: true })

  const temp = join(directory, `.${basename(file)}.${process.pid}.${Date.now()}.tmp`)
  await fs.writeFile(temp, text, 'utf8')
  try {
    await fs.rename(temp, file)
  } catch (error) {
    await fs.rm(temp, { force: true })
    throw error
  }
}

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await writeTextAtomic(file, `${JSON.stringify(value, null, 2)}\n`)
}

export async function readJsonFile(file: string): Promise<ReadJsonResult> {
  let text: string
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'missing' }
    throw error
  }

  try {
    return { status: 'ok', value: JSON.parse(text) as unknown }
  } catch {
    return { status: 'invalid' }
  }
}

/**
 * 把损坏或过期的文件改名留档，返回新路径；源文件不存在时返回 null。
 */
export async function backupFile(file: string, suffix: string): Promise<string | null> {
  const target = `${file}.${suffix}`
  try {
    await fs.rename(file, target)
    return target
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
