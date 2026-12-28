/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { EXIT, DEFAULT_MODEL } from './constants.js'
import { asWorkbenchError, WorkbenchError } from './errors.js'
import { Ledger } from './ledger.js'
import { TripoRunner } from './tripo-runner.js'
import { Workbench } from './workbench.js'

const HELP = `tripo-wb — trustworthy Tripo CLI workbench (phase 1: CLI + state machine)

Usage:
  tripo-wb account [--profile NAME]
  tripo-wb quote --prompt TEXT [--model tripo-v3.1] [--no-texture] [--pbr] [--name NAME] [--out-dir DIR]
  tripo-wb quote --front FILE [--left FILE] [--back FILE] [--right FILE] [options]
  tripo-wb quote --operation texture|convert|decimate|uv --source-task TASK_ID [--params JSON] [--name NAME]
  tripo-wb submit <quoteId> --approve <quoteId>
  tripo-wb reconcile <quoteId>
  tripo-wb sync [taskId]
  tripo-wb status <taskId>
  tripo-wb download <taskId> [--out-dir DIR]
  tripo-wb tasks
  tripo-wb show <quoteId|taskId>

Global options:
  --state-dir DIR   Ledger directory (default: $TRIPO_WB_STATE_DIR or ./.tripo-wb)
  --profile NAME    Existing tripo-cli profile; never switches accounts or regions
  --help            Show this help

Safety:
  quote is free (local dry-run) and spends nothing.
  submit spends credits and requires --approve with the exact quote id.
  A rejected quote is terminal. An uncertain quote must be reconciled, never resubmitted.
`

const OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  'state-dir': { type: 'string' },
  profile: { type: 'string' },
  prompt: { type: 'string' },
  model: { type: 'string' },
  name: { type: 'string' },
  'no-texture': { type: 'boolean' },
  pbr: { type: 'boolean' },
  front: { type: 'string' },
  left: { type: 'string' },
  back: { type: 'string' },
  right: { type: 'string' },
  approve: { type: 'string' },
  'out-dir': { type: 'string' },
  operation: { type: 'string' },
  'source-task': { type: 'string' },
  params: { type: 'string' },
}

function requirePositional(positionals, index, label) {
  const value = positionals[index]
  if (!value) throw new WorkbenchError('USAGE', `Missing ${label}. Run tripo-wb --help.`, {}, EXIT.USAGE)
  return value
}

export async function runCli(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env, cwd = process.cwd(), runner, ledger } = {}) {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: true })
  } catch (error) {
    const failure = new WorkbenchError('USAGE', error instanceof Error ? error.message : String(error), {}, EXIT.USAGE)
    stdout.write(`${JSON.stringify(failure.toJSON(), null, 2)}\n`)
    return EXIT.USAGE
  }
  const { values, positionals } = parsed
  const command = positionals[0]
  if (values.help || !command || command === 'help') {
    stdout.write(HELP)
    return command ? EXIT.OK : EXIT.USAGE
  }
  try {
    const stateDir = resolve(cwd, values['state-dir'] || env.TRIPO_WB_STATE_DIR || '.tripo-wb')
    runner ??= new TripoRunner({ env, cwd })
    ledger ??= await Ledger.open(stateDir)
    const workbench = new Workbench({ runner, ledger, stateDir, cwd, env })
    let exitCode = EXIT.OK
    let result
    switch (command) {
      case 'account':
        result = { ok: true, account: await workbench.account({ profile: values.profile }) }
        break
      case 'quote':
        if (values.operation && values.operation !== 'generate') {
          let params
          if (values.params !== undefined) {
            try { params = JSON.parse(values.params) } catch {
              throw new WorkbenchError('INVALID_INPUT', '--params must be a JSON object.', {}, EXIT.USAGE)
            }
          }
          result = await workbench.quote({
            operation: values.operation, sourceTaskId: values['source-task'], params, name: values.name,
            outDir: values['out-dir'], profile: values.profile,
          })
        } else {
          result = await workbench.quote({
            prompt: values.prompt, model: values.model ?? DEFAULT_MODEL, texture: !values['no-texture'], pbr: values.pbr === true, name: values.name,
            outDir: values['out-dir'], profile: values.profile, front: values.front, left: values.left, back: values.back, right: values.right,
          })
        }
        break
      case 'submit': {
        const quoteId = requirePositional(positionals, 1, 'quoteId')
        const outcome = await workbench.submit(quoteId, { approve: values.approve })
        exitCode = outcome.exitCode
        result = outcome.payload
        break
      }
      case 'reconcile': {
        const quoteId = requirePositional(positionals, 1, 'quoteId')
        const outcome = await workbench.reconcile(quoteId)
        exitCode = outcome.exitCode
        result = outcome.payload
        break
      }
      case 'sync': {
        const outcome = await workbench.sync(positionals[1])
        exitCode = outcome.exitCode
        result = outcome.payload
        break
      }
      case 'status': {
        const taskId = requirePositional(positionals, 1, 'taskId')
        const outcome = await workbench.sync(taskId)
        exitCode = outcome.exitCode
        result = outcome.payload
        break
      }
      case 'download': {
        const taskId = requirePositional(positionals, 1, 'taskId')
        result = await workbench.download(taskId, { outDir: values['out-dir'] })
        break
      }
      case 'tasks':
        result = workbench.listTasks()
        break
      case 'show':
        result = workbench.inspect(requirePositional(positionals, 1, 'quoteId or taskId'))
        break
      default:
        throw new WorkbenchError('USAGE', `Unknown command: ${command}. Run tripo-wb --help.`, {}, EXIT.USAGE)
    }
    stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return exitCode
  } catch (error) {
    const failure = asWorkbenchError(error)
    stdout.write(`${JSON.stringify(failure.toJSON(), null, 2)}\n`)
    return failure.exitCode
  }
}
