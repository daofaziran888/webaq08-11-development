<template>
  <section class="page">
    <header class="page-head">
      <div>
        <h2>刊发办理</h2>
        <p class="page-desc">按公报编号核对校对、审签、发布和归档登记。</p>
      </div>
    </header>
    <form class="filter-bar" @submit.prevent="search">
      <label class="filter-item">
        <span>公报编号 / 纸本期号</span>
        <input v-model="query" data-testid="workflow-query" required />
      </label>
      <button class="btn" data-testid="workflow-search" type="submit">查找公报</button>
    </form>
    <p class="workflow-message" role="status" data-testid="workflow-message">{{ message }}</p>
    <template v-if="result">
      <h3>{{ result.code }}</h3>
      <div class="workflow-stages">
        <section v-if="paperIssue && paper" class="workflow-stage" aria-label="纸本用印核对" data-testid="paper-panel">
          <h4>纸本用印核对（{{ paperIssue }}）</h4>
          <p v-if="!paper.archive.length && !paper.dispatch.length">本期暂无纸本用印记录</p>
          <template v-else>
            <p class="paper-group">存档件</p>
            <ul>
              <li v-for="item in paper.archive" :key="item.code" data-testid="paper-archive">
                <strong>{{ item.code }}</strong>
                <span class="paper-reason">{{ item.reason }}</span>
                <span>（{{ item.status }}，{{ item.actualUser ? `实际用印人：${item.actualUser}` : '尚未办结' }}{{ item.holder ? `，经办归属：${item.holder}` : '' }}）</span>
                <button
                  class="link"
                  type="button"
                  :data-testid="`review-archive-${item.code}`"
                  @click="reviewArchive(item)"
                >
                  只读核对
                </button>
              </li>
            </ul>
            <p class="paper-group">发放件</p>
            <ul>
              <li v-for="item in paper.dispatch" :key="item.code" data-testid="paper-dispatch">
                <strong>{{ item.code }}</strong>
                <span class="paper-reason">{{ item.reason }}</span>
                <span>（{{ item.status }}，{{ item.actualUser ? `实际用印人：${item.actualUser}` : '尚未办结' }}{{ item.holder ? `，经办归属：${item.holder}` : '' }}）</span>
              </li>
            </ul>
          </template>
          <p v-if="reviewed" data-testid="paper-reviewed">
            只读核对{{ reviewed.item }} {{ reviewed.code }}：{{ reviewed.reason }}
            （{{ reviewed.status }}，经办归属：{{ reviewed.holder || '—' }}）
          </p>
          <p v-if="verified" data-testid="paper-verified">
            已核对发放件 {{ verified.code }}：{{ verified.reason }}
          </p>
          <p v-if="pending" data-testid="paper-pending">
            本次发布已留待办，待核对发放件 {{ String(pending['用印编号'] ?? '') }}；可从本页重新核对后正式登记。
          </p>
          <p v-if="published" data-testid="paper-published">
            已正式发布，采用发放件 {{ String(published['用印编号'] ?? '') }}（发布登记 #{{ published.id }}）
          </p>
          <div class="page-actions">
            <button class="btn" data-testid="verify-dispatch" type="button" @click="verifyDispatch">核对发放件</button>
            <button
              class="btn primary"
              data-testid="prepare-publish"
              type="button"
              :disabled="!verified"
              @click="prepare('direct')"
            >
              直接登记纸本发布
            </button>
            <button
              class="btn"
              data-testid="prepare-pending"
              type="button"
              :disabled="!verified"
              @click="prepare('pending')"
            >
              留待办再核对
            </button>
            <button
              v-if="pending"
              class="btn primary"
              data-testid="confirm-publish"
              type="button"
              @click="confirmPending"
            >
              重新核对并正式登记
            </button>
          </div>
        </section>
        <section class="workflow-stage" aria-label="校对记录">
          <h4>校对记录</h4>
          <p>{{ result.proofingResult.message }}</p>
          <ul v-if="result.proofing.length">
            <li v-for="row in result.proofing" :key="row.id">
              <strong>{{ row['校对人'] }}</strong> {{ row['校对意见'] }}（{{ row.status }}）
            </li>
          </ul>
          <RouterLink to="/proofing">打开校对记录</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="审签记录">
          <h4>审签记录</h4>
          <p v-if="!result.approval.length">暂无该公报的审签记录</p>
          <ul v-else>
            <li v-for="row in result.approval" :key="row.id">
              <strong>{{ row['签发人'] }}</strong> {{ row['签发日期'] }}（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('sign', row.id)">签发</button>
            </li>
          </ul>
          <RouterLink to="/approval">打开审签记录</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="发布登记">
          <h4>发布登记</h4>
          <p>{{ result.approvalResult.reason }}</p>
          <p v-if="!result.publication.length">暂无该公报的发布登记</p>
          <ul v-else>
            <li v-for="row in result.publication" :key="row.id">
              <strong>{{ row['发布渠道'] }}</strong> {{ row['发布日期'] }}（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('publish', row.id)">登记发布</button>
              <button v-if="row.status === '已核准' && !row.abnormal && !result.archive.length" class="link" type="button" @click="execute('create-archive', row.id)">创建归档登记</button>
            </li>
          </ul>
          <RouterLink to="/publish">打开发布登记</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="归档管理">
          <h4>归档管理</h4>
          <p v-if="!result.archive.length">暂无该公报的归档登记</p>
          <ul v-else>
            <li v-for="row in result.archive" :key="row.id">
              <strong>{{ row['档案位置'] }}</strong> {{ row['保存份数'] }} 份（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('confirm-archive', row.id)">确认归档</button>
            </li>
          </ul>
          <RouterLink to="/archive">打开归档管理</RouterLink>
        </section>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { lookupPublication, runPublicationOperation, type WorkflowOperation } from '@/domain/publication-workflow'
import {
  confirmPaperPublish,
  paperIssueSnapshot,
  pendingPaperPublish,
  preparePaperPublish,
  publishedPaperPublish,
  type PaperEvidence,
} from '@/domain/paper-seal'
import { refreshFromStorage, subscribeRows } from '@/data/local-store'

const query = ref('')
const result = ref<ReturnType<typeof lookupPublication>>()
const message = ref('')
const paperIssue = ref('')
const paper = ref<ReturnType<typeof paperIssueSnapshot>>()
const reviewed = ref<PaperEvidence>()
const verified = ref<PaperEvidence>()
const pending = ref<ReturnType<typeof pendingPaperPublish>>()
const published = ref<ReturnType<typeof publishedPaperPublish>>()
let stopSubscribing: (() => void) | null = null

function search() {
  const code = query.value.trim()
  if (!code) return
  message.value = ''
  result.value = lookupPublication(code)
  paperIssue.value = code
  refreshPaper()
}

function refreshPaper() {
  if (!paperIssue.value) return
  refreshFromStorage()
  const snapshot = paperIssueSnapshot(paperIssue.value)
  paper.value = snapshot
  pending.value = snapshot.pending
  published.value = snapshot.publish
  // 已核对过的发放件仍以当前数据为准：存档件办结不会把它清掉，
  // 只有发放件本身被改动（事由变化 / 撤回）时才要求重新核对。
  if (verified.value) {
    const current = snapshot.dispatch.find((item) => item.code === verified.value?.code)
    if (
      !current
      || current.status !== '已核准'
      || current.reason !== verified.value.reason
    ) {
      verified.value = undefined
    } else {
      verified.value = current
    }
  }
}

/** 接班人只读核对存档件：不登记、不改变任何状态。 */
function reviewArchive(item: PaperEvidence) {
  reviewed.value = item
  message.value = `只读核对存档件 ${item.code}，用印事由：${item.reason}（未登记）`
}

function verifyDispatch() {
  if (!paper.value) return
  const row = paper.value.dispatch.find((item) => item.status === '已核准' && item.item === '发放件')
  if (!row) {
    verified.value = undefined
    message.value = '本期暂无已办结的发放件，核对不通过'
    return
  }
  verified.value = row
  message.value = `已核对发放件 ${row.code}，用印事由：${row.reason}`
}

function prepare(mode: 'direct' | 'pending') {
  if (!verified.value) return
  const outcome = preparePaperPublish({
    issue: paperIssue.value,
    mode,
    evidenceCode: verified.value.code,
    evidenceReason: verified.value.reason,
  })
  message.value = outcome.message
  refreshPaper()
  if (result.value) result.value = lookupPublication(result.value.code)
}

function confirmPending() {
  if (!pending.value) return
  const outcome = confirmPaperPublish(Number(pending.value.id))
  message.value = outcome.message
  refreshPaper()
}

function canOperate(status: string) {
  return status === '拟稿' || status === '待审读'
}

function execute(operation: WorkflowOperation, rowId: number) {
  if (!result.value) return
  const code = result.value.code
  const outcome = runPublicationOperation(code, operation, rowId)
  result.value = lookupPublication(code)
  message.value = outcome.message
}

onMounted(() => {
  // 另一窗口办结存档件后，本页只更新数据，不清掉已核对的发放件与待办入口。
  stopSubscribing = subscribeRows(() => refreshPaper())
})

onBeforeUnmount(() => {
  stopSubscribing?.()
})
</script>

<style scoped>
.paper-group {
  margin: .5rem 0 .25rem;
  font-size: 12px;
  color: var(--muted);
}
.paper-reason {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
.workflow-stages {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
  gap: 1rem;
}
.workflow-stage {
  min-width: 0;
  padding: 1rem;
  border: 1px solid #d7e0ea;
  border-radius: .5rem;
  overflow-wrap: anywhere;
}
.workflow-stage h4 {
  margin: 0 0 .75rem;
}
.workflow-stage li {
  margin-bottom: .5rem;
}
.workflow-message {
  min-height: 1.5em;
}
</style>
