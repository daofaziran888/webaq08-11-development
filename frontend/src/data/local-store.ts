import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'gazette-edit-desk:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function merged(parsed: Record<string, EntryRow[]>): Record<string, EntryRow[]> {
  return { ...clone(SEED_ROWS), ...parsed }
}

function readRaw(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  return window.localStorage.getItem(STORAGE_KEY)
}

// 每次写入后递增：两个窗口先后提交时，后写的一方必须重新读一遍再判断。
let revision = 0

export function storageRevision(): number {
  return revision
}

function parseRaw(raw: string): Record<string, EntryRow[]> | null {
  try {
    return merged(JSON.parse(raw) as Record<string, EntryRow[]>)
  } catch {
    return null
  }
}

let cache: Record<string, EntryRow[]> | null = null
let cachedRaw: string | null = null

const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // 单个订阅方出错不应影响其它页面重新取数
    }
  }
}

/**
 * 丢弃内存缓存，按 localStorage 里的最新内容重新装载。
 * 另一个窗口写入后，storage 事件可能晚到，业务动作开始前先显式同步一次。
 */
export function refreshFromStorage(): boolean {
  const raw = readRaw()
  if (raw === null) return false
  if (raw === cachedRaw) return false
  const parsed = parseRaw(raw)
  if (!parsed) return false
  cache = parsed
  cachedRaw = raw
  return true
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    const raw = readRaw()
    cache = raw !== null ? (parseRaw(raw) ?? clone(SEED_ROWS)) : clone(SEED_ROWS)
    cachedRaw = raw
    if (cachedRaw === null) {
      if (typeof window !== 'undefined' && window.localStorage) {
        cachedRaw = JSON.stringify(cache)
        window.localStorage.setItem(STORAGE_KEY, cachedRaw)
      }
    }
  } else {
    refreshFromStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  // 以 localStorage 为基准合并，避免把另一个窗口刚写入的其它模块覆盖掉。
  const raw = readRaw()
  const fresh = raw !== null ? parseRaw(raw) : null
  if (fresh) cache = fresh
  const next = { ...(cache ?? clone(SEED_ROWS)), [key]: rows }
  cache = next
  cachedRaw = JSON.stringify(next)
  revision += 1
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, cachedRaw)
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

/**
 * 订阅本地数据变化。同一窗口写入不会触发浏览器 storage 事件，
 * 因此由页面在动作完成后自行刷新；跨窗口同步走下面的监听。
 */
export function subscribeRows(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function notifyRowsChanged(): void {
  notify()
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    if (event.newValue === cachedRaw) return
    const parsed = event.newValue ? parseRaw(event.newValue) : null
    if (parsed) {
      cache = parsed
      cachedRaw = event.newValue
    }
    notify()
  })
}

export function storageKey(): string {
  return STORAGE_KEY
}
