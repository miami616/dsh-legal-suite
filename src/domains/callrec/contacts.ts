/**
 * callrec/contacts.ts — 本机通讯录反查（只读）。
 *
 * 通话记录（CallHistory）里的 ZNAME 绝大多数是空的，真正的联系人名称在
 * 通讯录数据库：`~/Library/Application Support/AddressBook/**\/AddressBook-v22.abcddb`
 * （根账号库往往是空壳，真实数据在 Sources/<UUID>/ 下）。
 *
 * 这里只做一件事：号码 → 姓名。读库前先复制（避免锁库），读不到就返回空，
 * 绝不让通讯录权限问题影响录音入库。
 */
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { normalizeNumber } from './core.ts'

const ADDRESSBOOK_ROOT = join(homedir(), 'Library/Application Support/AddressBook')
const DB_NAME = 'AddressBook-v22.abcddb'
const FIELD_SEP = String.fromCharCode(31)

export interface ContactBook {
  /** 完整号码 → 姓名 */
  byNumber: Map<string, string>
  /** 后 8 位 → 姓名（只在唯一时使用，避免误配） */
  bySuffix: Map<string, string>
}

const EMPTY_BOOK: ContactBook = { byNumber: new Map(), bySuffix: new Map() }

/** 通讯录里的一条「姓名 + 号码」。 */
export interface ContactRow {
  name: string
  number: string
}

/** 中文姓名：姓在前、名在后；公司/昵称兜底。 */
export function joinName(first: string, last: string, org: string, nick: string): string {
  const clean = (s: string): string => String(s ?? '').replace(/\s+/g, ' ').trim()
  const person = `${clean(last)}${clean(first)}`
  if (person !== '') return person
  if (clean(org) !== '') return clean(org)
  return clean(nick)
}

/** 由「姓名+号码」清单构建查询表；后 8 位重复时不使用该键。 */
export function buildContactBook(rows: readonly ContactRow[]): ContactBook {
  const byNumber = new Map<string, string>()
  const bySuffix = new Map<string, string>()
  const ambiguous = new Set<string>()
  for (const row of rows) {
    const num = normalizeNumber(row.number)
    const name = String(row.name ?? '').trim()
    if (num === '' || name === '') continue
    if (!byNumber.has(num)) byNumber.set(num, name)
    if (num.length >= 8) {
      const tail = num.slice(-8)
      const prev = bySuffix.get(tail)
      if (prev === undefined) bySuffix.set(tail, name)
      else if (prev !== name) ambiguous.add(tail)
    }
  }
  for (const k of ambiguous) bySuffix.delete(k)
  return { byNumber, bySuffix }
}

/** 号码 → 姓名：完整匹配优先，其次后 8 位（仅唯一时）。 */
export function lookupContact(book: ContactBook, number: string): string | undefined {
  const num = normalizeNumber(number)
  if (num === '') return undefined
  const exact = book.byNumber.get(num)
  if (exact !== undefined) return exact
  if (num.length >= 8) return book.bySuffix.get(num.slice(-8))
  return undefined
}

/* ───────────────────── 读本机通讯录 ───────────────────── */

function listDatabases(): string[] {
  const out: string[] = []
  const root = join(ADDRESSBOOK_ROOT, DB_NAME)
  if (existsSync(root)) out.push(root)
  try {
    for (const ent of readdirSync(join(ADDRESSBOOK_ROOT, 'Sources'), { withFileTypes: true })) {
      if (!ent.isDirectory()) continue
      const p = join(ADDRESSBOOK_ROOT, 'Sources', ent.name, DB_NAME)
      if (existsSync(p)) out.push(p)
    }
  } catch { /* 没有 Sources 目录 */ }
  return out
}

function readDatabase(db: string): ContactRow[] {
  const dir = mkdtempSync(join(tmpdir(), 'callrec-ab-'))
  try {
    const copy = join(dir, 'ab.db')
    for (const suf of ['', '-wal', '-shm']) {
      if (existsSync(db + suf)) copyFileSync(db + suf, copy + suf)
    }
    const bin = existsSync('/usr/bin/sqlite3') ? '/usr/bin/sqlite3' : 'sqlite3'
    const sql = 'SELECT p.ZFIRSTNAME, p.ZLASTNAME, p.ZORGANIZATION, p.ZNICKNAME, n.ZFULLNUMBER' +
      ' FROM ZABCDPHONENUMBER n JOIN ZABCDRECORD p ON p.Z_PK = n.ZOWNER' +
      " WHERE n.ZFULLNUMBER IS NOT NULL AND n.ZFULLNUMBER <> '';"
    const r = spawnSync(bin, ['-separator', FIELD_SEP, copy, sql], {
      encoding: 'utf8', timeout: 15000, maxBuffer: 32 * 1024 * 1024,
    })
    const rows: ContactRow[] = []
    for (const line of String(r.stdout ?? '').split('\n')) {
      if (line.trim() === '') continue
      const p = line.split(FIELD_SEP)
      if (p.length < 5) continue
      const name = joinName(p[0] ?? '', p[1] ?? '', p[2] ?? '', p[3] ?? '')
      if (name === '') continue
      rows.push({ name, number: String(p[4] ?? '') })
    }
    return rows
  } catch {
    return []
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

let cached: { book: ContactBook; at: number } | undefined

/** 读全部通讯录库（根 + Sources），5 分钟内复用结果。 */
export function loadContactBook(force = false): ContactBook {
  const now = Date.now()
  if (!force && cached !== undefined && now - cached.at < 5 * 60 * 1000) return cached.book
  const rows: ContactRow[] = []
  try {
    for (const db of listDatabases()) rows.push(...readDatabase(db))
  } catch { /* 通讯录不可读就用空表 */ }
  const book = rows.length === 0 ? EMPTY_BOOK : buildContactBook(rows)
  cached = { book, at: now }
  return book
}

/** 测试/诊断用：清掉缓存。 */
export function resetContactCache(): void {
  cached = undefined
}

/** 诊断：返回读到的联系人数与库文件数。 */
export function contactBookSummary(): { databases: number; contacts: number; numbers: number } {
  const dbs = listDatabases()
  const book = loadContactBook()
  return { databases: dbs.length, contacts: book.byNumber.size, numbers: book.byNumber.size }
}
