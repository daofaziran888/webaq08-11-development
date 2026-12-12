import { beforeEach, describe, expect, it } from 'vitest'

import { SEED_ROWS } from '@/data/seed'
import { listRows, saveRows } from '@/data/local-store'
import {
  completeSealByCode,
  completeSealById,
  confirmPaperPublish,
  handOutSeal,
  paperIssueSnapshot,
  pendingPaperPublish,
  preparePaperPublish,
  publishedPaperPublish,
  reassignSeal,
  sealHolder,
  takeBackSeal,
} from './paper-seal'

const ARCHIVE = 'YY-2026-04-存档-01'
const DISPATCH = 'YY-2026-04-发放-02'

function reset() {
  for (const key of Object.keys(SEED_ROWS)) {
    saveRows(key, JSON.parse(JSON.stringify(SEED_ROWS[key])))
  }
}

function holderOf(code: string): string {
  const row = listRows('seal').find((item) => item['用印编号'] === code)
  return String(row?.['经办归属'] ?? '')
}

describe('纸本用印逐笔交接', () => {
  beforeEach(reset)

  it('只交出指定的一笔，另一笔经办归属照旧', () => {
    const out = handOutSeal(ARCHIVE, '周编辑', '李编辑')
    expect(out.ok).toBe(true)
    expect(holderOf(ARCHIVE)).toBe('李编辑')
    expect(holderOf(DISPATCH)).toBe('周编辑')

    const handovers = listRows('handover').filter((row) => row['关联用印编号'])
    expect(handovers).toHaveLength(1)
    expect(handovers[0]['关联用印编号']).toBe(ARCHIVE)
    expect(handovers[0]['交接动作']).toBe('交出')
  })

  it('接班人不能办另一笔，失权页不能产生用印记录', () => {
    handOutSeal(ARCHIVE, '周编辑', '李编辑')
    const denied = completeSealByCode(DISPATCH, '李编辑')
    expect(denied.ok).toBe(false)
    expect(denied.message).toContain('无办理权限')
    expect(listRows('seal').find((row) => row['用印编号'] === DISPATCH)?.status).not.toBe('已核准')
    expect(listRows('seal').filter((row) => row.status === '已核准' && row['用印编号'] === DISPATCH)).toHaveLength(0)
  })

  it('收回后出班人可直接办结，也能从原交接单重新接办', () => {
    handOutSeal(ARCHIVE, '周编辑', '李编辑')
    const taken = takeBackSeal(ARCHIVE, '周编辑')
    expect(taken.ok).toBe(true)
    expect(holderOf(ARCHIVE)).toBe('周编辑')

    const before = listRows('seal').find((row) => row['用印编号'] === ARCHIVE)!
    expect(before.status).not.toBe('已核准')
    // 失权页仍可读原事由
    expect(String(before['用印事由'])).toContain('存档')

    const reassigned = reassignSeal(ARCHIVE, '周编辑')
    expect(reassigned.ok).toBe(true)
    expect(holderOf(ARCHIVE)).toBe('李编辑')

    expect(takeBackSeal(ARCHIVE, '周编辑').ok).toBe(true)
    const done = completeSealByCode(ARCHIVE, '周编辑')
    expect(done.ok).toBe(true)
    expect(done.message).toContain('实际用印人：周编辑')
  })

  it('两个旧页先后提交时，存档件只办结一次', () => {
    handOutSeal(ARCHIVE, '周编辑', '李编辑')
    const seal = listRows('seal').find((row) => row['用印编号'] === ARCHIVE)!
    const first = completeSealById(Number(seal.id), '李编辑')
    expect(first.ok).toBe(true)
    expect(sealHolder(listRows('seal').find((row) => row['用印编号'] === ARCHIVE)!)).toBe('李编辑')

    const second = completeSealById(Number(seal.id), '李编辑')
    expect(second.ok).toBe(false)
    expect(second.message).toContain('已办结')
    const completed = listRows('seal').filter((row) => row['用印编号'] === ARCHIVE && row.status === '已核准')
    expect(completed).toHaveLength(1)
  })

  it('越权提交不改变经办归属也不产生实际用印人', () => {
    handOutSeal(ARCHIVE, '周编辑', '李编辑')
    const result = completeSealByCode(ARCHIVE, '周编辑')
    expect(result.ok).toBe(false)
    const row = listRows('seal').find((item) => item['用印编号'] === ARCHIVE)!
    expect(row.status).not.toBe('已核准')
    expect(String(row['实际用印人'] ?? '')).toBe('')
  })
})

describe('纸本刊发采用发放件', () => {
  beforeEach(reset)

  it('存档件办结前也能采用原先核对过的发放件直接登记', () => {
    completeSealByCode(DISPATCH, '周编辑')
    const prepared = preparePaperPublish({
      issue: '2026-04',
      mode: 'direct',
      evidenceCode: DISPATCH,
      evidenceReason: String(listRows('seal').find((row) => row['用印编号'] === DISPATCH)!['用印事由']),
      actor: '李编辑',
    })
    expect(prepared.ok).toBe(true)
    expect(prepared.status).toBe('已核准')
    const publish = publishedPaperPublish('2026-04')!
    expect(publish['用印编号']).toBe(DISPATCH)
    expect(String(publish['刊发依据'])).toContain(DISPATCH)

    // 存档件此时仍未办结，刊发后不受影响
    const archive = listRows('seal').find((row) => row['用印编号'] === ARCHIVE)!
    expect(archive.status).not.toBe('已核准')
    expect(sealHolder(archive)).toBe('周编辑')
  })

  it('不能采用存档件作为刊发依据', () => {
    completeSealByCode(ARCHIVE, '周编辑')
    const result = preparePaperPublish({ issue: '2026-04', mode: 'direct', evidenceCode: ARCHIVE })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('发放件')
  })

  it('留待办后可从原页重新核对并正式登记', () => {
    completeSealByCode(DISPATCH, '周编辑')
    const pendingResult = preparePaperPublish({ issue: '2026-04', mode: 'pending', evidenceCode: DISPATCH })
    expect(pendingResult.ok).toBe(true)
    expect(pendingResult.status).toBe('待审读')
    const pending = pendingPaperPublish('2026-04')!
    expect(pending['用印编号']).toBe(DISPATCH)
    expect(pending.status).not.toBe('已核准')

    const confirmed = confirmPaperPublish(Number(pending.id))
    expect(confirmed.ok).toBe(true)
    expect(publishedPaperPublish('2026-04')!['用印编号']).toBe(DISPATCH)
  })

  it('存档件办结后发放件不做更正，两次发布采用同一发放件', () => {
    completeSealByCode(DISPATCH, '周编辑')
    preparePaperPublish({ issue: '2026-04', mode: 'direct', evidenceCode: DISPATCH })
    const before = publishedPaperPublish('2026-04')!
    completeSealByCode(ARCHIVE, '周编辑')
    const after = publishedPaperPublish('2026-04')!
    expect(after).toEqual(before)
    expect(after['用印编号']).toBe(DISPATCH)

    const snapshot = paperIssueSnapshot('2026-04')
    expect(snapshot.completedArchive).toBe(1)
    expect(snapshot.completedDispatch).toBe(1)
    expect(snapshot.dispatch.find((item) => item.code === DISPATCH)?.actualUser).toBe('周编辑')
    expect(snapshot.publish?.['用印编号']).toBe(DISPATCH)
  })

  it('按期号区分不同的纸本发布', () => {
    completeSealByCode(DISPATCH, '周编辑')
    preparePaperPublish({ issue: '2026-04', mode: 'direct', evidenceCode: DISPATCH })
    expect(pendingPaperPublish('2026-09')).toBeUndefined()
    expect(publishedPaperPublish('2026-09')).toBeUndefined()
  })
})
