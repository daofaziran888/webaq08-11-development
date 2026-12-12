import type { EntryRow } from '@/data/types'

export const MODULE = 'handover'
export const ENTITY = '编务交接'
export const NAME = '编务交接'
export const OPERATION_TERM = "确认交接"
export const FIELDS = ["交出编辑", "接手编辑", "交接文稿", "交接标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["交出编辑", "接手编辑", "交接文稿"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认交接": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 带关联用印编号的交接单走纸本交接的逐笔校验。 */
export function prepareAction(
  row: EntryRow,
  action: string,
  actor?: string,
): { error?: string; patch?: Partial<EntryRow> } {
  if (action !== '确认交接') return {}
  const link = String(row['关联用印编号'] ?? '').trim()
  if (!link) return {}
  const mode = String(row['交接动作'] ?? '').trim()
  if (mode !== '交出' && mode !== '收回') {
    return { error: '纸本用印交接单需要填写交接动作（交出 / 收回）' }
  }
  if (row.status === '已核准') {
    return { error: `这笔纸本用印交接（${link}）已经确认生效` }
  }
  const from = String(row['交出编辑'] ?? '').trim()
  const to = String(row['接手编辑'] ?? '').trim()
  if (!from || !to || from === to) {
    return { error: '纸本用印交接需要区分交出编辑和接手编辑' }
  }
  void actor
  return {
    patch: {
      '交接前经办': mode === '交出' ? from : to,
      '交接后经办': mode === '交出' ? to : from,
      '交接状态': '已生效',
    },
  }
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
