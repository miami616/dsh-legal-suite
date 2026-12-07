/**
 * viaim-backfill-summaries.mjs — 把存量讯飞录音的纪要换成讯飞云端整理好的报告。
 *
 * 背景：旧版同步只读 detail.summary（会议/通话常为空），忽略了 st（结构化报告）
 * 与 mind（思维导图），导致本地模型给每条讯飞录音重提炼了一份纪要。本脚本对已入库
 * 的 viaim 录音重新取云端文本，优先采用 st 报告，替换本地那份（旧纪要留作备份）。
 *
 * 安全边界：
 *   · 默认 dry-run，只统计不落盘；--apply 才写。
 *   · 只写旁车（_transcripts/<id>.json），**不写索引**——避免与正在运行的 live 实例
 *     并发写 recordings.json 互相覆盖（历史事故）。hasSummary 早已为 true，无需改索引。
 *   · 不下载音频、不跑 ASR，只读云端文本。
 *   · 逐条节流（默认 800ms），连续鉴权失败即中止，避免高频调用触发讯飞清凭证。
 *
 * 运行：pnpm build && node scripts/viaim-backfill-summaries.mjs [--apply] [--limit N] [--pace ms]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getViaimDetail, pickViaimSummary, resolveViaimCli, viaimAvailability } from '../lib/domains/callrec/viaim.js'

const args = process.argv.slice(2)
const flag = (name, dflt) => { const i = args.indexOf('--' + name); return i === -1 ? dflt : (args[i + 1] ?? dflt) }
const apply = args.includes('--apply')
const limit = Number(flag('limit', '0')) || 0
const pace = Math.max(200, Number(flag('pace', '800')) || 800)

const metaPath = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'agentlex', 'callrec', 'meta.json')
const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
const base = meta.recordingsDir
const indexPath = join(base, 'recordings.json')
const tdir = join(base, '_transcripts')
const recs = JSON.parse(readFileSync(indexPath, 'utf8'))

const targets = recs.filter((r) => {
  if (r.source !== 'viaim' || r.deleted === true || !r.id.startsWith('viaim:')) return false
  const p = join(tdir, r.id + '.json')
  const d = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {}
  return d.summarySource !== 'viaim · 讯飞'
})

console.log(`库目录: ${base}`)
console.log(`讯飞录音总数: ${recs.filter((r) => r.source === 'viaim' && !r.deleted).length}，待回填: ${targets.length}`)
console.log(`模式: ${apply ? 'APPLY（写旁车）' : 'DRY-RUN（只统计）'}，节流 ${pace}ms${limit ? `，上限 ${limit}` : ''}`)

// dry-run 只数候选，不调 CLI——避免为统计而发起数百次云端请求触发风控
if (!apply) {
  console.log(`\n待回填 ${limit > 0 ? Math.min(limit, targets.length) : targets.length} 条（纪要来源非讯飞）。`)
  console.log('云端是否已有报告需逐条取详情确认，加 --apply 实际执行（只改旁车，不动索引）。')
  process.exit(0)
}

const cli = resolveViaimCli()
if (cli === undefined) { console.error('找不到 viaim-cli'); process.exit(1) }
const avail = await viaimAvailability(cli)
if (!avail.loggedIn) { console.error('viaim-cli 未登录，先登录再回填'); process.exit(1) }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let updated = 0, cloudEmpty = 0, failed = 0, consecutiveAuthFail = 0
const list = limit > 0 ? targets.slice(0, limit) : targets

for (let i = 0; i < list.length; i += 1) {
  const rec = list[i]
  const recordId = rec.id.slice('viaim:'.length)
  const p = join(tdir, rec.id + '.json')
  const before = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { id: rec.id }
  try {
    const detail = await getViaimDetail(cli, recordId)
    const summary = pickViaimSummary(detail)
    if (summary === '') { cloudEmpty += 1; consecutiveAuthFail = 0 }
    else {
      consecutiveAuthFail = 0
      if (apply) {
        const oldTodos = before.todos ?? []
        const incoming = (detail.todos ?? []).map((text) => ({ text, done: oldTodos.find((t) => t.text === text)?.done === true }))
        const todos = incoming.length > 0 ? incoming : oldTodos
        const replacedLocal = (before.summary ?? '') !== '' && before.summarySource !== 'viaim · 讯飞'
        const prevViews = before.views ?? before.viaimViews ?? {}
        const views = {
          report: (detail.report ?? '').trim() !== '' ? detail.report : prevViews.report,
          mind: (detail.mind ?? '').trim() !== '' ? detail.mind : prevViews.mind,
          realtime: (detail.realtime ?? []).length > 0 ? detail.realtime : prevViews.realtime,
          overview: (detail.overview ?? '').trim() !== '' ? detail.overview : prevViews.overview,
        }
        const hasViews = views.report || views.mind || views.realtime || views.overview
        const next = {
          ...before, id: rec.id,
          sumStatus: 'done', summary, summarySource: 'viaim · 讯飞',
          todos: todos.length > 0 ? todos : undefined,
          ...(replacedLocal ? { localSummaryBackup: before.summary } : {}),
          views: hasViews ? views : undefined,
          viewsSource: hasViews ? 'viaim' : before.viewsSource,
          updatedAt: new Date().toISOString(),
        }
        writeFileSync(p, JSON.stringify(next, null, 1))
      }
      updated += 1
    }
  } catch (e) {
    failed += 1
    const msg = e instanceof Error ? e.message : String(e)
    if (/登录|login|auth|凭证|token/i.test(msg)) consecutiveAuthFail += 1
    else consecutiveAuthFail = 0
    if (consecutiveAuthFail >= 3) { console.error(`\n连续鉴权失败，中止（避免触发讯飞清凭证）：${msg}`); break }
  }
  if ((i + 1) % 20 === 0) console.log(`  进度 ${i + 1}/${list.length}：采用 ${updated}，云端无 ${cloudEmpty}，失败 ${failed}`)
  if (i < list.length - 1) await sleep(pace)
}

console.log(`\n完成：${apply ? '已回填' : '可回填'} ${updated} 条，云端暂无纪要 ${cloudEmpty} 条，失败 ${failed} 条`)
if (!apply && updated > 0) console.log('加 --apply 实际写入（只改旁车，不动索引）。')
