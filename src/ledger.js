/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { mkdir, readFile, writeFile, rename, chmod } from 'node:fs/promises'
import { join } from 'node:path'

const EMPTY = () => ({ version: 1, quotes: {}, tasks: {} })

/** Atomic, owner-only JSON ledger. Phase 1 is intentionally a single-process serialized store. */
export class Ledger {
  constructor(directory) {
    this.directory = directory
    this.file = join(directory, 'ledger.json')
    this.data = EMPTY()
  }

  static async open(directory) {
    const ledger = new Ledger(directory)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    try {
      const parsed = JSON.parse(await readFile(ledger.file, 'utf8'))
      if (parsed?.version !== 1) throw new Error(`unsupported ledger version ${parsed?.version}`)
      ledger.data = { ...EMPTY(), ...parsed, quotes: { ...(parsed.quotes ?? {}) }, tasks: { ...(parsed.tasks ?? {}) } }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      await ledger.save()
    }
    return ledger
  }

  async save() {
    const temporary = `${this.file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temporary, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 })
    await chmod(temporary, 0o600).catch(() => {})
    await rename(temporary, this.file)
  }
}
