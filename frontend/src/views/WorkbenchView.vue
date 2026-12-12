<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <!-- Cross-module interaction panel -->
    <details class="cross-module-panel" open>
      <summary class="cm-header">跨模块数据流 · 安全审计 {{ crossState.length > 0 ? `(${crossState.length}项)` : '' }}</summary>
      <div class="cm-body">
        <div v-for="item in crossState" :key="item.key" class="cm-item" :class="item.severity">
          <span class="cm-label">{{ item.label }}</span>
          <span class="cm-value">{{ item.value }}</span>
          <span v-if="item.action" class="cm-action">
            <button class="link" type="button" @click="runCrossAction(item)">{{ item.action }}</button>
          </span>
        </div>
        <div v-if="!crossState.length" class="cm-empty">当前模块暂无跨模块数据流提示</div>
      </div>
    </details>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="policy-bar" data-testid="policy-bar" @submit.prevent="savePolicy">
      <label class="policy-item">
        <span>当前操作人</span>
        <input v-model="policy.actor" data-testid="policy-actor" placeholder="按办理权限逐笔校验" />
      </label>
      <template v-if="meta.key === 'seal'">
        <label class="policy-item">
          <span>接手编辑</span>
          <input v-model="policy.to" data-testid="policy-to" placeholder="交出这一笔时的接手人" />
        </label>
      </template>
      <template v-if="meta.key === 'handover'">
        <label class="policy-item">
          <span>关联用印编号</span>
          <input v-model="policy.code" data-testid="policy-code" placeholder="如 YY-2026-04-存档-01" />
        </label>
        <label class="policy-item">
          <span>交接动作</span>
          <select v-model="policy.mode" data-testid="policy-mode">
            <option value="">不关联纸本用印</option>
            <option value="交出">交出</option>
            <option value="收回">收回</option>
          </select>
        </label>
        <p v-if="policy.mode" class="policy-hint">
          {{ policy.mode === '交出' ? '交出编辑把这一笔交给接手编辑' : '交出编辑从当前经办人手中收回这一笔' }}
        </p>
      </template>
      <button class="btn" data-testid="policy-save" type="submit">保存办理设置</button>
      <span class="policy-hint">设置只在当前窗口生效，刷新保留。</span>
    </form>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll" :data-revision="rowRevision"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th v-if="hasExtra">办理权限</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td v-if="hasExtra" class="row-extra">{{ cellExtra(row) }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in actionsFor(row)"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + (hasExtra ? 3 : 2)" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="crossMessage" class="cross-info">{{ crossMessage }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import {
  canPublishAfterApproval,
  checkProofingBeforeApproval,
  triggerArchiveAfterPublish,
  checkReferencedRetractions,
  updatePublishAfterRetract,
  verifyApprovalChain,
  getCrossModuleDashboard,
  syncArchiveCopiesFromDistribution,
  monthlyStatistics,
} from '@/domain/cross-module'
import { sealAdopted, sealActualUser, sealCode, sealHandoverState, sealHolder, sealItem, confirmPaperHandover, handOutSeal, takeBackSeal, findSealByCode } from '@/domain/paper-seal'
import { refreshFromStorage, storageRevision, subscribeRows } from '@/data/local-store'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)

const POLICY_KEY = `gazette-edit-desk:policy:${props.moduleKey}`
const policy = ref<{ actor: string; code: string; mode: string; to: string }>(readPolicy())
const rowRevision = ref(0)
let stopSubscribing: (() => void) | null = null
// 本窗口打开时各笔用印的经办归属：窗口的操作人身份不随另一个窗口的交接漂移。
const openingHolders = ref<Record<number, string>>({})
let holdersCaptured = false

function readPolicy(): { actor: string; code: string; mode: string; to: string } {
  const empty = { actor: '', code: '', mode: '', to: '' }
  if (typeof window === 'undefined' || !window.localStorage) return empty
  try {
    const raw = window.localStorage.getItem(POLICY_KEY)
    return raw ? { ...empty, ...JSON.parse(raw) } : empty
  } catch {
    return empty
  }
}

function savePolicy(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(POLICY_KEY, JSON.stringify(policy.value))
  }
}

/** 纸本用印记录多显示一项「办理权限」，其余模块维持原样。 */
const CELL_EXTRA: Record<string, (row: EntryRow) => string> = {
  seal: (row) => {
    if (row.status === '已核准') return `实际用印人：${sealActualUser(row) || '—'}`
    return `${sealCode(row)} · ${sealItem(row)} · 经办归属：${sealHolder(row) || '—'}${sealHandoverState(row) === '未交接' ? '' : `（${sealHandoverState(row)}）`}${sealAdopted(row) === '是' ? ' · 刊发采用' : ''}`
  },
  handover: (row) => {
    const code = String(row['关联用印编号'] ?? '').trim()
    if (!code) return ''
    return `${code} · ${String(row['交接动作'] ?? '')} · ${String(row['交接前经办'] ?? '—')} → ${String(row['交接后经办'] ?? '—')} · ${String(row['交接状态'] ?? '')}`
  },
}

const cellExtra: ((row: EntryRow) => string) | undefined = CELL_EXTRA[meta.key]
const hasExtra = Boolean(cellExtra)

/**
 * 当前窗口的操作人：优先用办理设置里填的人；没填就固定为本窗口打开时的经办归属。
 * 这样另一个窗口把权限交出去后，旧页面不会跟着变成新经办人。
 */
function pageOperator(row: EntryRow): string {
  return policy.value.actor.trim() || openingHolders.value[Number(row.id)] || ''
}

function actionsFor(row: EntryRow): string[] {
  if (meta.key === 'seal') {
    if (row.status === '已核准') return ['送交审读', '申请撤回']
    return ['登记用印', '交出', '收回', '送交审读', '申请撤回']
  }
  if (meta.key === 'handover' && String(row['关联用印编号'] ?? '').trim()) {
    return row.status === '已核准'
      ? ['重新接办', '送交审读', '申请撤回']
      : ['确认交接', '送交审读', '申请撤回']
  }
  return meta.actions
}

const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const crossMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])

interface CrossItem { key: string; label: string; value: string; severity: 'info' | 'warn' | 'error'; action?: string; actionArgs?: Record<string, unknown> }

const crossState = computed<CrossItem[]>(() => {
  const items: CrossItem[] = []
  const key = meta.key

  if (key === 'approval') {
    for (const row of rows.value) {
      const code = String(row['文稿编号'] ?? '')
      if (code) {
        const pf = checkProofingBeforeApproval(code)
        items.push({
          key: `proofing-${code}`,
          label: `校对→审签 (${code})`,
          value: pf.message,
          severity: pf.canApprove ? 'info' : 'warn',
          action: !pf.canApprove && pf.failed.length > 0 ? '查看校对失败详情' : undefined,
        })
      }
    }
  }

  if (key === 'publish') {
    for (const row of rows.value) {
      const code = String(row['公报编号'] ?? '')
      if (code) {
        const ap = canPublishAfterApproval(code)
        items.push({
          key: `approval-${code}`,
          label: `审签→发布 (${code})`,
          value: ap.reason,
          severity: ap.allowed ? 'info' : 'warn',
        })
      }
    }
  }

  if (key === 'retract') {
    for (const row of rows.value) {
      if (row.status === '已核准') {
        const pid = Number(row.id)
        items.push({
          key: `retract-publish-${pid}`,
          label: `撤回→发布 (ID:${pid})`,
          value: '撤回完成后将更新发布登记状态',
          severity: 'warn',
          action: '执行关联发布更新',
          actionArgs: { fn: 'updatePublishAfterRetract', id: pid },
        })
      }
    }
    if (rows.value.length === 0) {
      for (const row of rows.value) {
        items.push({
          key: `ref-check`,
          label: '引用撤回检查',
          value: '检查被引用公报是否已撤回',
          severity: 'info',
        })
        break
      }
    }
  }

  if (key === 'archive') {
    for (const row of rows.value) {
      const code = String(row['档案标识'] ?? '') || String(row['备注'] ?? '')
      items.push({
        key: `dist-archive-${row.id}`,
        label: `分发→归档`,
        value: '分发完成后关联归档保存份数',
        severity: 'info',
        action: '同步分发份数',
        actionArgs: { fn: 'syncArchiveCopiesFromDistribution' },
      })
      break
    }
  }

  if (key === 'format') {
    items.push({
      key: 'format-approval-link',
      label: '格式审查→审签',
      value: '格式审查不合格则禁止签发',
      severity: 'info',
    })
  }

  if (key === 'schedule') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      items.push({
        key: `deadline-${row.id}`,
        label: `截稿日期`,
        value: `截稿日：${String(row['截稿日期'] ?? '-')}，检查文稿提交时限`,
        severity: 'info',
      })
      break
    }
  }

  if (key === 'handover') {
    items.push({
      key: 'handover-summary',
      label: '待处理汇总',
      value: '汇总所有待处理文稿、审签、校对与发布登记',
      severity: 'info',
    })
  }

  if (key === 'monthly') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const month = String(row['统计月份'] ?? '')
      if (month) {
        const stats = monthlyStatistics(month)
        items.push({
          key: `stats-${month}`,
          label: `统计：${month}`,
          value: `刊发${stats.publishCount}篇，退稿率${stats.rejectRate}%`,
          severity: 'info',
        })
      }
      break
    }
  }

  if (key === 'audit') {
    items.push({
      key: 'audit-format-link',
      label: '质量检查→格式审查',
      value: '质量检查结论影响格式审查规则的严格程度',
      severity: 'info',
    })
  }

  // Security audit for article
  if (key === 'article') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['公报编号'] ?? row['文稿标识'] ?? '')
      if (code) {
        const chain = verifyApprovalChain(code)
        items.push({
          key: `security-${code}`,
          label: `安全审核 (${code})`,
          value: chain.verified ? '审核链完整' : chain.missing.join('；'),
          severity: chain.verified ? 'info' : 'error',
        })
      }
    }
  }

  if (key === 'column') {
    items.push({
      key: 'column-article-link',
      label: '栏目→文稿',
      value: '栏目刊登类别决定文稿归类',
      severity: 'info',
    })
  }

  if (key === 'annex') {
    items.push({
      key: 'annex-format-link',
      label: '附件→格式审查',
      value: '附件形式决定格式审查的审查项目',
      severity: 'info',
    })
  }

  if (key === 'reference') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['引用文号'] ?? '')
      if (code) {
        const rr = checkReferencedRetractions(code)
        items.push({
          key: `ref-retract-${code}`,
          label: `引用→撤回 (${code})`,
          value: rr.message,
          severity: rr.needsCorrection ? 'error' : 'info',
        })
      }
    }
  }

  if (key === 'notice') {
    items.push({
      key: 'notice-flow-link',
      label: '通知→审签/校对',
      value: '编务通知下达后影响审签和校对流程',
      severity: 'info',
    })
  }

  return items
})

function runCrossAction(item: CrossItem) {
  crossMessage.value = ''
  try {
    const fn = String(item.actionArgs?.fn ?? '')
    if (fn === 'updatePublishAfterRetract') {
      const result = updatePublishAfterRetract(Number(item.actionArgs?.id))
      crossMessage.value = result.message
    } else if (fn === 'syncArchiveCopiesFromDistribution') {
      const result = syncArchiveCopiesFromDistribution()
      crossMessage.value = `同步了${result.updated}条分发份数`
    }
    void reload()
  } catch (error) {
    crossMessage.value = error instanceof Error ? error.message : '跨模块操作失败'
  }
}
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    if (meta.key === 'handover') {
      const issue = createValues.value['关联用印编号']?.trim()
      if (issue) {
        const seal = findSealByCode(issue)
        if (!seal) throw new Error(`没有找到用印编号 ${issue}`)
        createValues.value['交接文稿'] = createValues.value['交接文稿']?.trim() || `纸本用印 ${issue}`
        if (createValues.value['交接动作'] === '交出') {
          const outcome = handOutSeal(issue, createValues.value['交出编辑'], createValues.value['接手编辑'])
          if (!outcome.ok) throw new Error(outcome.message)
          showCreate.value = false
          crossMessage.value = outcome.message
          await reload()
          return
        }
        if (createValues.value['交接动作'] === '收回') {
          const outcome = takeBackSeal(issue, createValues.value['交出编辑'])
          if (!outcome.ok) throw new Error(outcome.message)
          showCreate.value = false
          crossMessage.value = outcome.message
          await reload()
          return
        }
      }
    }
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    if (meta.key === 'seal') {
      const code = sealCode(row)
      const pageActor = pageOperator(row)
      if (action === '交出') {
        const outcome = handOutSeal(code, pageActor, policy.value.to)
        if (!outcome.ok) throw new Error(outcome.message)
        crossMessage.value = outcome.message
        await reload()
        return
      }
      if (action === '收回') {
        const outcome = takeBackSeal(code, pageActor)
        if (!outcome.ok) throw new Error(outcome.message)
        crossMessage.value = outcome.message
        await reload()
        return
      }
    }
    if (meta.key === 'handover' && action === '重新接办') {
      const outcome = confirmPaperHandover(Number(row.id), true)
      if (!outcome.ok) throw new Error(outcome.message)
      crossMessage.value = outcome.message
      await reload()
      return
    }
    if (meta.key === 'handover' && String(row['关联用印编号'] ?? '').trim() && action === '确认交接') {
      // 纸本用印交接单确认时，同时把办理权限落到那一笔用印上。
      const outcome = confirmPaperHandover(Number(row.id))
      if (!outcome.ok) throw new Error(outcome.message)
      crossMessage.value = outcome.message
      await reload()
      return
    }
    const actor = meta.key === 'seal' ? pageOperator(row) : policy.value.actor
    const result = await applyAction(meta.key, Number(row.id), action, { actor })
    if (!result.ok) throw new Error(result.message)
    crossMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
    await reload()
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  // 记录原按钮的锚点：行内按钮随状态增减时，DOM 重建会丢焦点，需要放回等价按钮。
  const focusAnchor = readFocusAnchor()
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (meta.key === 'seal' && !holdersCaptured && payload.items.length) {
      openingHolders.value = Object.fromEntries(
        payload.items.map((row) => [Number(row.id), sealHolder(row)]),
      )
      holdersCaptured = true
    }
    // 列表变化不改动横向滚动与焦点：表格 DOM 只做原地补丁。
    rowRevision.value = storageRevision()
    if (focusAnchor) {
      await nextTick()
      restoreFocus(focusAnchor)
    }
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

type FocusAnchor = { rowId: string; action: string; actions: string[]; order: number }

function readFocusAnchor(): FocusAnchor | null {
  const active = document.activeElement as HTMLElement | null
  if (!active || !active.closest?.('tbody')) return null
  const testId = active.getAttribute('data-testid') ?? ''
  const matched = /^action-(.+)-(.+)$/.exec(testId)
  if (!matched) return null
  const row = active.closest('tr')
  const buttons = row ? [...row.querySelectorAll<HTMLElement>('.row-actions button')] : []
  return {
    rowId: matched[1],
    action: matched[2],
    actions: buttons.map((button) => button.textContent?.trim() ?? ''),
    order: buttons.indexOf(active),
  }
}

function restoreFocus(anchor: FocusAnchor): void {
  const row = document.querySelector<HTMLElement>(`[data-testid="row-${anchor.rowId}"]`)
  if (!row) return
  const scroller = row.closest<HTMLElement>('.table-scroll')
  const scrollLeft = scroller?.scrollLeft ?? 0
  const scrollTop = scroller?.scrollTop ?? 0
  const buttons = [...row.querySelectorAll<HTMLElement>('.row-actions button')]
  const same = buttons.find((button) => button.getAttribute('data-testid') === `action-${anchor.rowId}-${anchor.action}`)
  const fallback = buttons[Math.min(anchor.order, buttons.length - 1)] ?? buttons[0]
  const target = same ?? fallback
  if (!target) return
  target.focus({ preventScroll: true })
  // 焦点放回后把裁剪区恢复到原来的横向/纵向位置，行相对裁剪区不动。
  if (scroller) {
    scroller.scrollLeft = scrollLeft
    scroller.scrollTop = scrollTop
  }
}

onMounted(() => {
  void reload()
  // 另一个窗口里交接 / 办结后，本页按新数据原地重绘，不重置滚动位置和焦点。
  stopSubscribing = subscribeRows(() => {
    refreshFromStorage()
    void reload()
  })
})

onBeforeUnmount(() => {
  stopSubscribing?.()
})
</script>
