import type { EntryRow } from '@/data/types'

export const MODULE = 'seal'
export const ENTITY = '印鉴使用'
export const NAME = '印鉴使用'
export const OPERATION_TERM = "登记用印"
export const FIELDS = ["印鉴类型", "用印日期", "用印事由", "印鉴标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["印鉴类型", "用印日期", "用印事由"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记用印": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 印鉴使用的额外校验：办理「登记用印」必须持有这一笔的办理权限。
 * 返回错误文案表示不能办理，返回 patch 表示本次动作要一并落盘的字段。
 */
export function prepareAction(
  row: EntryRow,
  action: string,
  actor?: string,
): { error?: string; patch?: Partial<EntryRow> } {
  if (action !== '登记用印') return {}
  const code = String(row['用印编号'] ?? '').trim() || `YY-${String(row.id).padStart(4, '0')}`
  if (row.status === '已核准') {
    return { error: `用印 ${code} 已办结，实际用印人：${String(row['实际用印人'] ?? '').trim() || '—'}，同一笔不重复登记` }
  }
  const holder = String(row['经办归属'] ?? '').trim() || String(row['经手编辑'] ?? '').trim()
  const operator = String(actor ?? '').trim()
  if (operator && holder && operator !== holder) {
    return { error: `用印 ${code} 当前由 ${holder} 经办，${operator} 已无办理权限，本次提交未产生用印记录` }
  }
  const actual = operator || holder
  if (!actual) return { error: '无法确定实际用印人' }
  return {
    patch: {
      '实际用印人': actual,
      '经办归属': holder || actual,
      '登记日期': new Date().toISOString().slice(0, 10),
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
