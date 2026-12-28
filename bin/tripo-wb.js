#!/usr/bin/env node
/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { runCli } from '../src/cli.js'

process.exitCode = await runCli(process.argv.slice(2))
