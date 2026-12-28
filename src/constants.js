/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
export const VIEW_ORDER = Object.freeze(['front', 'left', 'back', 'right'])
export const DEFAULT_MODEL = 'tripo-v3.1'
export const DEFAULT_QUOTE_TTL_MS = 10 * 60 * 1000
export const DEFAULT_SUBMIT_TIMEOUT_MS = 90_000
export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000

export const EXIT = Object.freeze({
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  AUTH: 3,
  BALANCE: 4,
  POLICY: 5,
  TASK: 6,
  NETWORK: 7,
  NOT_FOUND: 8,
})

export const QUOTE_STATUS = Object.freeze({
  ESTIMATED: 'estimated',
  SUBMITTING: 'submitting',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
  UNCERTAIN: 'uncertain',
  FAILED: 'failed',
  EXPIRED: 'expired',
})

export const TASK_STATUS = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  UNKNOWN: 'unknown',
})

export const PROVIDER_STATUS = Object.freeze({
  queued: TASK_STATUS.QUEUED,
  running: TASK_STATUS.RUNNING,
  success: TASK_STATUS.SUCCEEDED,
  failed: TASK_STATUS.FAILED,
  cancelled: TASK_STATUS.CANCELLED,
  canceled: TASK_STATUS.CANCELLED,
})

export const EXPECTED_TASK_TYPE = Object.freeze({
  text: 'text_to_model',
  image: 'image_to_model',
  multiview: 'multiview_to_model',
})
