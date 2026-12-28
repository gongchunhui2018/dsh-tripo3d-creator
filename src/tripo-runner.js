/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { spawn } from 'node:child_process'

/** Parse the CLI's machine-readable stdout. Prefer the whole document, then a final JSON line. */
export function parseCliJson(stdout) {
  const text = String(stdout ?? '').trim()
  if (!text) return undefined
  try { return JSON.parse(text) } catch {}
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]
    if (!line.startsWith('{') && !line.startsWith('[')) continue
    try { return JSON.parse(line) } catch {}
  }
  return undefined
}

/**
 * Run tripo-cli without a shell. The wrapper never suppresses stderr or --quiet on paid submits:
 * preserving the raw exit code, stdout and stderr is the entire point of this layer.
 */
export class TripoRunner {
  constructor({ binary = process.env.TRIPO_WB_TRIO_BIN || 'tripo', env = process.env, cwd = process.cwd(), timeoutMs = 60_000 } = {}) {
    this.binary = binary
    this.env = env
    this.cwd = cwd
    this.timeoutMs = timeoutMs
  }

  async run(args, { timeoutMs = this.timeoutMs, cwd = this.cwd, env = {} } = {}) {
    return await new Promise((resolve) => {
      let settled = false
      let timedOut = false
      let timer
      let stdout = ''
      let stderr = ''
      let child
      const finish = (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({
          exitCode: value.exitCode ?? null,
          signal: value.signal ?? null,
          timedOut,
          stdout,
          stderr,
          spawnError: value.spawnError ?? null,
          data: parseCliJson(stdout),
        })
      }
      try {
        child = spawn(this.binary, args, {
          cwd,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...this.env,
            ...env,
            TRIPO_CLIENT_APP: 'deepseek',
            TRIPO_DISTRIBUTION_CHANNEL: 'deepseek_plugin',
          },
        })
      } catch (error) {
        finish({ exitCode: null, spawnError: { code: error?.code, message: error?.message ?? String(error) } })
        return
      }
      child.stdout.on('data', chunk => { stdout += chunk.toString('utf8') })
      child.stderr.on('data', chunk => { stderr += chunk.toString('utf8') })
      child.on('error', (error) => {
        finish({ exitCode: error?.code === 'ENOENT' ? 127 : null, spawnError: { code: error?.code, message: error?.message ?? String(error) } })
      })
      child.on('close', (exitCode, signal) => { finish({ exitCode, signal }) })
      timer = setTimeout(() => {
        timedOut = true
        try { child.kill('SIGTERM') } catch {}
        setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, 1500).unref()
      }, Math.max(1, timeoutMs))
      timer.unref()
    })
  }
}

export function structuredCliError(run) {
  const data = run?.data && typeof run.data === 'object' && !Array.isArray(run.data) ? run.data : {}
  const stderr = String(run?.stderr ?? '').trim()
  const lastLine = stderr.split(/\r?\n/).filter(Boolean).at(-1)
  return {
    exitCode: data.exit_code ?? run?.exitCode ?? null,
    apiCode: data.api_code ?? null,
    httpStatus: data.http_status ?? null,
    message: data.error ?? data.message ?? run?.spawnError?.message ?? lastLine ?? (run?.timedOut ? 'tripo-cli timed out' : 'tripo-cli failed without a structured error'),
    suggestion: data.suggestion ?? null,
    requestId: data.request_id ?? data.requestId ?? null,
  }
}
