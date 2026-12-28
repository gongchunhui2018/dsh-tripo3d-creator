/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
export class WorkbenchError extends Error {
  constructor(code, message, details = {}, exitCode = 1) {
    super(message)
    this.name = 'WorkbenchError'
    this.code = code
    this.details = details
    this.exitCode = exitCode
  }
  toJSON() {
    return { ok: false, error: { code: this.code, message: this.message, details: this.details } }
  }
}

export function asWorkbenchError(error) {
  if (error instanceof WorkbenchError) return error
  return new WorkbenchError('INTERNAL_ERROR', error instanceof Error ? error.message : String(error))
}
