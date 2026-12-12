import { listRows, refreshFromStorage, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

/**
 * 纸本公报逐笔用印交接。
 *
 * 一笔纸本用印就是「印鉴使用」里的一行：
 * 用印编号唯一，纸本件别区分存档件 / 发放件，经办归属是当前唯一有权办理的人。
 * 交接不动记录本身，只改经办归属，并把每一次交出 / 收回登记成「编务交接」单。
 */

export const ITEM_ARCHIVE = '存档件'
export const ITEM_DISPATCH = '发放件'
export const HANDOVER_PENDING = '待确认'
export const HANDOVER_EFFECTIVE = '已生效'
export const HANDOVER_HANDED = '已交出'
export const HANDOVER_TAKEN = '已收回'
export const HANDOVER_NONE = '未交接'
export const ADOPTED_YES = '是'
export const ADOPTED_NO = ''

const SEAL_FIELDS = {
  code: ['用印编号', '编号'],
  item: ['纸本件别', '件别', '纸本类型'],
  issue: ['公报期号', '期号'],
  holder: ['经办归属', '办理人', '经办人'],
  actual: ['实际用印人'],
  handover: ['交接状态'],
  adopted: ['刊发采用', '采用'],
} as const

const HANDOVER_FIELDS = {
  link: ['关联用印编号', '用印编号'],
  action: ['交接动作', '动作'],
  before: ['交接前经办', '交接前'],
  after: ['交接后经办', '交接后'],
  state: ['交接状态'],
} as const

function pick(row: EntryRow, keys: readonly string[]): string {
  for (const key of keys) {
    const value = row[key]
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value).trim()
    }
  }
  return ''
}

export function sealCode(row: EntryRow): string {
  const code = pick(row, SEAL_FIELDS.code)
  if (code) return code
  // 早期登记的记录没有用印编号时，用固定规则派生一个，保证交接可引用。
  return row.id ? `YY-${String(row.id).padStart(4, '0')}` : ''
}

export function sealItem(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.item) || ITEM_ARCHIVE
}

export function sealIssue(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.issue)
}

export function sealReason(row: EntryRow): string {
  return String(row['用印事由'] ?? '').trim()
}

export function sealHolder(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.holder) || String(row['经手编辑'] ?? '').trim()
}

export function sealActualUser(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.actual)
}

export function sealHandoverState(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.handover) || HANDOVER_NONE
}

export function sealAdopted(row: EntryRow): string {
  return pick(row, SEAL_FIELDS.adopted)
}

export function handoverLink(row: EntryRow): string {
  return pick(row, HANDOVER_FIELDS.link)
}

export function handoverAction(row: EntryRow): string {
  return pick(row, HANDOVER_FIELDS.action)
}

export function handoverState(row: EntryRow): string {
  return pick(row, HANDOVER_FIELDS.state) || (row.status === '已核准' ? HANDOVER_EFFECTIVE : HANDOVER_PENDING)
}

export function isCompleted(row: EntryRow): boolean {
  return row.status === '已核准'
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export function nextRowId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

export function issueMatches(row: EntryRow, issue: string): boolean {
  const target = issue.trim()
  if (!target) return false
  const candidates = [
    pick(row, SEAL_FIELDS.issue),
    String(row['公报编号'] ?? '').trim(),
    String(row['印鉴标识'] ?? '').trim(),
  ].filter(Boolean)
  return candidates.some((value) => value === target || value.includes(target) || target.includes(value))
}

export function sealRows(): EntryRow[] {
  refreshFromStorage()
  return listRows('seal')
}

export function sealRowsForIssue(issue: string): EntryRow[] {
  return sealRows().filter((row) => issueMatches(row, issue))
}

export function findSealByCode(code: string): EntryRow | undefined {
  return sealRows().find((row) => sealCode(row) === code)
}

export function findSealById(id: number): EntryRow | undefined {
  return sealRows().find((row) => Number(row.id) === id)
}

export function paperSealRows(): EntryRow[] {
  // 有纸本件别 / 期号 / 用印编号的记录才进入纸本交接视图。
  return sealRows().filter((row) =>
    pick(row, SEAL_FIELDS.item) || pick(row, SEAL_FIELDS.issue) || pick(row, SEAL_FIELDS.code),
  )
}

/** 新建印鉴使用记录时补齐纸本用印所需字段。 */
export function decorateSealCreate(values: Record<string, string>, id: number): void {
  if (!values['纸本件别']?.trim()) values['纸本件别'] = ITEM_ARCHIVE
  if (!values['经办归属']?.trim()) values['经办归属'] = values['经手编辑']?.trim() || '印章管理员'
  if (!values['交接状态']?.trim()) values['交接状态'] = HANDOVER_NONE
  if (!values['实际用印人']) values['实际用印人'] = ''
  if (!values['刊发采用']) values['刊发采用'] = ADOPTED_NO
  if (!values['用印编号']?.trim()) {
    const issue = values['公报期号']?.trim() || values['用印日期']?.trim() || today()
    const item = values['纸本件别']?.trim() || ITEM_ARCHIVE
    values['用印编号'] = `YY-${issue}-${item}-${String(id).padStart(2, '0')}`
  }
}

function saveSealRow(updated: EntryRow): void {
  const rows = sealRows()
  const index = rows.findIndex((row) => Number(row.id) === Number(updated.id))
  const next = index < 0 ? [...rows, updated] : rows.map((row, i) => (i === index ? updated : row))
  saveRows('seal', next)
}

function handoverRows(): EntryRow[] {
  refreshFromStorage()
  return listRows('handover')
}

function saveHandoverRows(rows: EntryRow[]): void {
  saveRows('handover', rows)
}

function makeHandover(values: {
  code: string
  action: string
  from: string
  to: string
  before: string
  after: string
  actor: string
  note: string
}): EntryRow {
  const rows = handoverRows()
  const id = nextRowId(rows)
  const date = today()
  return {
    id,
    交出编辑: values.from,
    接手编辑: values.to,
    交接文稿: `纸本用印 ${values.code}`,
    交接标识: `HY-${values.code}-${String(id).padStart(2, '0')}`,
    经手编辑: values.actor,
    登记日期: date,
    备注: values.note,
    关联用印编号: values.code,
    交接动作: values.action,
    交接前经办: values.before,
    交接后经办: values.after,
    交接状态: HANDOVER_EFFECTIVE,
    status: '已核准',
    pending: false,
    abnormal: false,
  }
}

function appendHandover(entry: EntryRow): void {
  saveHandoverRows([...handoverRows(), entry])
}

/** 出班人在印鉴台把某一笔交给接班人。 */
export function handOutSeal(code: string, from: string, to: string): ActionResult {
  refreshFromStorage()
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `没有找到用印编号 ${code}` }
  if (isCompleted(seal)) {
    return { ok: false, message: `用印 ${code} 已办结，实际用印人：${sealActualUser(seal) || '—'}，不再交接` }
  }
  const holder = sealHolder(seal)
  // 未指定交出人时，以这一笔当前的经办归属为准。
  const outgoing = from.trim() || holder
  const incoming = to.trim()
  if (!outgoing || !incoming) return { ok: false, message: '交接需要填写交出编辑和接手编辑' }
  if (holder !== outgoing) {
    return { ok: false, message: `用印 ${code} 当前由 ${holder || '未登记'} 经办，${outgoing} 不能交出` }
  }
  if (outgoing === incoming) return { ok: false, message: '接手编辑不能与交出编辑相同' }

  const updated: EntryRow = {
    ...seal,
    '经办归属': incoming,
    '交接状态': HANDOVER_HANDED,
  }
  saveSealRow(updated)
  appendHandover(makeHandover({
    code,
    action: '交出',
    from: outgoing,
    to: incoming,
    before: outgoing,
    after: incoming,
    actor: outgoing,
    note: `把 ${code} 的办理权限交给 ${incoming}`,
  }))
  return { ok: true, message: `用印 ${code} 已交给 ${incoming}，接班人只能办理这一笔` }
}

/** 最近一次把这一笔交给当前经办人的交接单。 */
export function lastHandOut(code: string): EntryRow | undefined {
  const holder = (() => {
    const seal = findSealByCode(code)
    return seal ? sealHolder(seal) : ''
  })()
  return [...handoverRows()].reverse().find((row) =>
    handoverLink(row) === code
    && handoverAction(row) === '交出'
    && String(row['接手编辑'] ?? '') === holder,
  )
}

/** 出班人收回某一笔的办理权限。 */
export function takeBackSeal(code: string, actor: string): ActionResult {
  refreshFromStorage()
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `没有找到用印编号 ${code}` }
  if (isCompleted(seal)) {
    return { ok: false, message: `用印 ${code} 已办结，实际用印人：${sealActualUser(seal) || '—'}，权限无需收回` }
  }
  const holder = sealHolder(seal)
  const origin = lastHandOut(code)
  const outgoing = actor.trim() || String(origin?.['交出编辑'] ?? '').trim()
  if (!outgoing) return { ok: false, message: '收回权限需要填写当前经办人（出班人）' }
  if (holder === outgoing) {
    return { ok: false, message: `用印 ${code} 已在 ${outgoing} 手中，无需收回` }
  }

  const rows = handoverRows()
  const handOut = [...rows].reverse().find((row) =>
    handoverLink(row) === code
    && handoverAction(row) === '交出'
    && String(row['交出编辑'] ?? '') === outgoing
    && String(row['接手编辑'] ?? '') === holder,
  )
  if (!handOut) {
    return { ok: false, message: `用印 ${code} 不是由 ${outgoing} 交给 ${holder} 的，不能收回` }
  }

  const updated: EntryRow = {
    ...seal,
    '经办归属': outgoing,
    '交接状态': HANDOVER_TAKEN,
  }
  saveSealRow(updated)
  appendHandover(makeHandover({
    code,
    action: '收回',
    from: outgoing,
    to: holder,
    before: holder,
    after: outgoing,
    actor: outgoing,
    note: `从 ${holder} 收回 ${code} 的办理权限`,
  }))
  return { ok: true, message: `已收回用印 ${code} 的办理权限，当前由 ${outgoing} 经办` }
}

/** 收回后从原交接单重新接办。 */
export function reassignSeal(code: string, actor: string): ActionResult {
  refreshFromStorage()
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `没有找到用印编号 ${code}` }
  if (isCompleted(seal)) {
    return { ok: false, message: `用印 ${code} 已办结，实际用印人：${sealActualUser(seal) || '—'}，不能重新接办` }
  }
  const rows = handoverRows()
  const handOut = [...rows].reverse().find((row) =>
    handoverLink(row) === code
    && handoverAction(row) === '交出'
    && String(row['交出编辑'] ?? '') === actor.trim(),
  )
  if (!handOut) {
    return { ok: false, message: `没有找到 ${actor} 对用印 ${code} 的原交接单` }
  }
  const incoming = String(handOut['接手编辑'] ?? '').trim()
  if (!incoming) return { ok: false, message: `原交接单缺少接手编辑` }
  if (sealHolder(seal) !== actor.trim()) {
    return { ok: false, message: `用印 ${code} 当前由 ${sealHolder(seal) || '未登记'} 经办，${actor} 不能重新接办` }
  }

  saveSealRow({ ...seal, '经办归属': incoming, '交接状态': HANDOVER_HANDED })
  const index = rows.findIndex((row) => Number(row.id) === Number(handOut.id))
  const nextHandover: EntryRow = {
    ...handOut,
    status: '已核准',
    pending: false,
    '交接前经办': actor.trim(),
    '交接后经办': incoming,
    '交接状态': HANDOVER_EFFECTIVE,
  }
  saveHandoverRows(rows.map((row, i) => (i === index ? nextHandover : row)))
  return { ok: true, message: `已从原交接单重新接办，用印 ${code} 仍由 ${incoming} 办理` }
}

/**
 * 在「编务交接」里确认一笔带关联用印编号的交接单。
 * 与印鉴台上的交出 / 收回走同一套校验。
 */
export function confirmPaperHandover(handoverId: number, reTake = false): ActionResult {
  refreshFromStorage()
  const rows = handoverRows()
  const handover = rows.find((row) => Number(row.id) === handoverId)
  if (!handover) return { ok: false, message: `没有找到编号为 ${handoverId} 的编务交接` }
  const code = handoverLink(handover)
  if (!code) return { ok: false, message: '这笔编务交接没有关联用印编号' }
  const action = handoverAction(handover)
  const from = String(handover['交出编辑'] ?? '').trim()
  const to = String(handover['接手编辑'] ?? '').trim()

  if (reTake) return reassignSeal(code, from)

  if (action !== '交出' && action !== '收回') {
    return { ok: false, message: '纸本用印交接单需要填写交接动作（交出 / 收回）' }
  }
  if (handover.status === '已撤回') return { ok: false, message: '这笔交接单已撤回，不能确认' }
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `没有找到关联用印编号 ${code}` }
  if (isCompleted(seal)) {
    return { ok: false, message: `用印 ${code} 已办结，实际用印人：${sealActualUser(seal) || '—'}，不能再交接` }
  }
  const holder = sealHolder(seal)
  if (action === '交出') {
    if (holder !== from) {
      return { ok: false, message: `用印 ${code} 当前由 ${holder || '未登记'} 经办，${from} 不能交出` }
    }
    if (!to || to === from) return { ok: false, message: '接手编辑不能为空或与交出编辑相同' }
    saveSealRow({ ...seal, '经办归属': to, '交接状态': HANDOVER_HANDED })
  } else {
    if (holder !== to) {
      return { ok: false, message: `用印 ${code} 当前由 ${holder || '未登记'} 经办，与交接单的接手编辑 ${to} 不一致` }
    }
    if (!from || from === to) return { ok: false, message: '收回权限需要由原交出编辑办理' }
    saveSealRow({ ...seal, '经办归属': from, '交接状态': HANDOVER_TAKEN })
  }

  const updated: EntryRow = {
    ...handover,
    status: '已核准',
    pending: false,
    '交接前经办': holder,
    '交接后经办': action === '交出' ? to : from,
    '交接状态': HANDOVER_EFFECTIVE,
  }
  saveHandoverRows(rows.map((row) => (Number(row.id) === handoverId ? updated : row)))
  return {
    ok: true,
    message: action === '交出'
      ? `用印 ${code} 已交给 ${to}`
      : `已收回用印 ${code} 的办理权限，当前由 ${from} 经办`,
  }
}

/**
 * 办理用印。每次提交都重新读一遍存储，同时校验当前权限与本笔是否已办结，
 * 两个旧页面先后提交时也只有第一笔会真正办结。
 */
export function completeSealById(id: number, actor: string): ActionResult {
  refreshFromStorage()
  const rows = sealRows()
  const seal = rows.find((row) => Number(row.id) === Number(id))
  if (!seal) return { ok: false, message: `没有找到编号为 ${id} 的印鉴使用记录` }
  const code = sealCode(seal)
  if (isCompleted(seal)) {
    return {
      ok: false,
      message: `用印 ${code} 已办结，实际用印人：${sealActualUser(seal) || '—'}，同一笔不重复登记`,
    }
  }
  const holder = sealHolder(seal)
  const operator = actor.trim()
  if (operator && holder && operator !== holder) {
    return {
      ok: false,
      message: `用印 ${code} 当前由 ${holder} 经办，${operator} 已无办理权限，本次提交未产生用印记录`,
    }
  }
  const actual = operator || holder
  if (!actual) return { ok: false, message: '无法确定实际用印人' }
  if (sealHandoverState(seal) === HANDOVER_HANDED && operator !== holder) {
    return { ok: false, message: `用印 ${code} 已交出，只能由 ${holder} 办理` }
  }
  const updated: EntryRow = {
    ...seal,
    '实际用印人': actual,
    '登记日期': today(),
    status: '已核准',
    pending: false,
    abnormal: false,
  }
  saveSealRow(updated)
  return { ok: true, message: `用印 ${code} 已办结，实际用印人：${actual}` }
}

export function completeSealByCode(code: string, actor: string): ActionResult {
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `没有找到用印编号 ${code}` }
  return completeSealById(Number(seal.id), actor)
}

// ====== 纸本刊发 ======

export type PaperEvidence = {
  code: string
  item: string
  issue: string
  reason: string
  holder: string
  actualUser: string
  status: string
  adopted: string
  rowId: number
}

export function evidenceOf(row: EntryRow): PaperEvidence {
  return {
    code: sealCode(row),
    item: sealItem(row),
    issue: sealIssue(row),
    reason: sealReason(row),
    holder: sealHolder(row),
    actualUser: sealActualUser(row),
    status: String(row.status ?? ''),
    adopted: sealAdopted(row),
    rowId: Number(row.id),
  }
}

export function dispatchRowsForIssue(issue: string): EntryRow[] {
  return sealRowsForIssue(issue).filter((row) => sealItem(row) === ITEM_DISPATCH)
}

export function archiveRowsForIssue(issue: string): EntryRow[] {
  return sealRowsForIssue(issue).filter((row) => sealItem(row) === ITEM_ARCHIVE)
}

export function approvedDispatchForIssue(issue: string): EntryRow | undefined {
  const rows = dispatchRowsForIssue(issue).filter((row) => isCompleted(row) && !row.abnormal)
  return rows.find((row) => sealAdopted(row) === ADOPTED_YES) ?? rows[0]
}

export function paperPublishRows(issue: string): EntryRow[] {
  refreshFromStorage()
  const target = issue.trim()
  if (!target) return []
  return listRows('publish').filter((row) => {
    const issueValue = String(row['纸本期号'] ?? '').trim()
    const code = String(row['公报编号'] ?? '').trim()
    return issueValue === target
      || code === target
      || (String(row['发布渠道'] ?? '') === '纸本刊发' && (code.includes(target) || target.includes(code)))
  })
}

export function pendingPaperPublish(issue: string): EntryRow | undefined {
  return paperPublishRows(issue).find((row) =>
    row.status !== '已核准' && row.status !== '已撤回' && String(row['核对状态'] ?? '') === '待重新核对',
  )
}

export function publishedPaperPublish(issue: string): EntryRow | undefined {
  return paperPublishRows(issue).find((row) => row.status === '已核准')
}

export type PrepareMode = 'direct' | 'pending'

export type PrepareInput = {
  issue: string
  mode: PrepareMode
  actor?: string
  evidenceCode?: string
  evidenceReason?: string
}

export type PrepareResult = ActionResult & {
  publishId?: number
  status?: '已核准' | '待审读'
  evidence?: PaperEvidence
}

function markAdopted(code: string, issue: string): void {
  const rows = sealRows()
  if (issue.trim()) {
    const next = rows.map((row) => {
      if (!issueMatches(row, issue)) return row
      const shouldAdopt = sealCode(row) === code
      if (sealAdopted(row) === (shouldAdopt ? ADOPTED_YES : ADOPTED_NO)) return row
      return { ...row, '刊发采用': shouldAdopt ? ADOPTED_YES : ADOPTED_NO }
    })
    saveRows('seal', next)
  } else {
    const next = rows.map((row) => (sealCode(row) === code ? { ...row, '刊发采用': ADOPTED_YES } : row))
    saveRows('seal', next)
  }
}

function persistPublishRow(values: {
  issue: string
  evidence: PaperEvidence
  actor: string
  status: '已核准' | '待审读'
  existing?: EntryRow
}): EntryRow {
  const rows = listRows('publish')
  const issue = values.issue.trim()
  const verified = values.status === '已核准'
  const entry: EntryRow = {
    ...(values.existing ?? {}),
    id: values.existing ? Number(values.existing.id) : nextRowId(rows),
    公报编号: String(values.existing?.['公报编号'] ?? `纸本-${issue}`),
    发布日期: String(values.existing?.['发布日期'] ?? today()),
    发布渠道: '纸本刊发',
    发布标识: String(values.existing?.['发布标识'] ?? `ZB-${issue}`),
    经手编辑: values.actor || String(values.existing?.['经手编辑'] ?? ''),
    登记日期: today(),
    备注: values.existing ? String(values.existing['备注'] ?? '') : '',
    用印编号: values.evidence.code,
    纸本件别: values.evidence.item,
    纸本期号: issue,
    刊发依据: `发放件 ${values.evidence.code}：${values.evidence.reason}`,
    核对状态: verified ? '已核对' : '待重新核对',
    status: values.status,
    pending: !verified,
    abnormal: false,
  }
  const next = values.existing
    ? rows.map((row) => (Number(row.id) === Number(entry.id) ? entry : row))
    : [...rows, entry]
  saveRows('publish', next)
  return entry
}

/**
 * 登记纸本发布。直接办理与留待办都只采用发放件；存档件是否办结不影响这次刊发。
 */
export function preparePaperPublish(input: PrepareInput): PrepareResult {
  const issue = input.issue.trim()
  if (!issue) return { ok: false, message: '请先填写公报期号' }
  refreshFromStorage()

  let evidenceRow: EntryRow | undefined
  if (input.evidenceCode) {
    evidenceRow = findSealByCode(input.evidenceCode)
    if (!evidenceRow) {
      return { ok: false, message: `原先核对过的发放件 ${input.evidenceCode} 已不存在，请从原页重新核对` }
    }
  } else {
    evidenceRow = approvedDispatchForIssue(issue)
  }
  if (!evidenceRow) {
    return { ok: false, message: `本期暂无已核准的发放件，不能登记纸本发布` }
  }
  if (!issueMatches(evidenceRow, issue)) {
    return { ok: false, message: `用印 ${sealCode(evidenceRow)} 不属于本期，不能用于本次刊发` }
  }
  if (sealItem(evidenceRow) !== ITEM_DISPATCH) {
    return { ok: false, message: `只能用发放件办理刊发，${sealCode(evidenceRow)} 是${sealItem(evidenceRow)}` }
  }
  if (!isCompleted(evidenceRow)) {
    return { ok: false, message: `发放件 ${sealCode(evidenceRow)} 尚未办结，不能登记纸本发布` }
  }
  if (input.evidenceReason !== undefined && input.evidenceReason !== sealReason(evidenceRow)) {
    return { ok: false, message: `发放件 ${sealCode(evidenceRow)} 的用印事由已变更，请从原页重新核对` }
  }

  const evidence = evidenceOf(evidenceRow)
  const existingPublished = publishedPaperPublish(issue)
  if (existingPublished && existingPublished['用印编号'] === evidence.code) {
    markAdopted(evidence.code, issue)
    return {
      ok: true,
      message: `本期纸本发布已正式登记，采用发放件 ${evidence.code}`,
      publishId: Number(existingPublished.id),
      status: '已核准',
      evidence,
    }
  }
  if (existingPublished) {
    return { ok: false, message: `本期纸本发布已采用发放件 ${String(existingPublished['用印编号'] ?? '')}，不能改用其它记录` }
  }

  const existingPending = pendingPaperPublish(issue)
  if (input.mode === 'pending') {
    const row = persistPublishRow({
      issue,
      evidence,
      actor: input.actor ?? '',
      status: '待审读',
      existing: existingPending,
    })
    return {
      ok: true,
      message: `本次纸本发布已留在待办，等待从原页重新核对发放件 ${evidence.code}`,
      publishId: Number(row.id),
      status: '待审读',
      evidence,
    }
  }

  const row = persistPublishRow({
    issue,
    evidence,
    actor: input.actor ?? '',
    status: '已核准',
    existing: existingPending,
  })
  markAdopted(evidence.code, issue)
  return {
    ok: true,
    message: `本次纸本发布已正式登记，采用发放件 ${evidence.code}，用印编号已写入发布登记`,
    publishId: Number(row.id),
    status: '已核准',
    evidence,
  }
}

/** 把留在待办的纸本发布重新核对发放件后正式登记。 */
export function confirmPaperPublish(publishId: number, actor = ''): PrepareResult {
  refreshFromStorage()
  const rows = listRows('publish')
  const publish = rows.find((row) => Number(row.id) === Number(publishId))
  if (!publish) return { ok: false, message: `没有找到编号为 ${publishId} 的发布登记` }
  if (publish.status === '已核准') {
    const code = String(publish['用印编号'] ?? '')
    return {
      ok: true,
      message: `本次纸本发布已正式登记，采用发放件 ${code}`,
      publishId,
      status: '已核准',
      evidence: code ? (() => { const seal = findSealByCode(code); return seal ? evidenceOf(seal) : undefined })() : undefined,
    }
  }
  const code = String(publish['用印编号'] ?? '').trim()
  const seal = findSealByCode(code)
  if (!seal) return { ok: false, message: `待办指向的发放件 ${code} 已不存在，请从原页重新核对` }
  if (sealItem(seal) !== ITEM_DISPATCH) return { ok: false, message: `待办指向的 ${code} 不是发放件` }
  if (!isCompleted(seal)) return { ok: false, message: `发放件 ${code} 尚未办结，不能正式登记` }

  const issue = String(publish['纸本期号'] ?? '').trim()
  const evidence = evidenceOf(seal)
  const updated: EntryRow = {
    ...publish,
    status: '已核准',
    pending: false,
    abnormal: false,
    '核对状态': '已核对',
    '用印编号': evidence.code,
    '纸本件别': evidence.item,
    '刊发依据': `发放件 ${evidence.code}：${evidence.reason}`,
    '经手编辑': actor || String(publish['经手编辑'] ?? ''),
    '登记日期': today(),
  }
  saveRows('publish', rows.map((row) => (Number(row.id) === publishId ? updated : row)))
  markAdopted(evidence.code, issue)
  return {
    ok: true,
    message: `本次纸本发布已正式登记，采用发放件 ${evidence.code}`,
    publishId,
    status: '已核准',
    evidence,
  }
}

/** 导出前的核对视图：同一期纸本用印的件别、编号、实际用印人与刊发采用。 */
export function paperIssueSnapshot(issue: string): {
  issue: string
  archive: PaperEvidence[]
  dispatch: PaperEvidence[]
  completedArchive: number
  completedDispatch: number
  publish?: EntryRow
  pending?: EntryRow
} {
  const rows = sealRowsForIssue(issue)
  const archive = rows.filter((row) => sealItem(row) === ITEM_ARCHIVE)
  const dispatch = rows.filter((row) => sealItem(row) === ITEM_DISPATCH)
  return {
    issue,
    archive: archive.map(evidenceOf),
    dispatch: dispatch.map(evidenceOf),
    completedArchive: archive.filter(isCompleted).length,
    completedDispatch: dispatch.filter(isCompleted).length,
    publish: publishedPaperPublish(issue),
    pending: pendingPaperPublish(issue),
  }
}
