/**
 * callrec — 通话录音域数据模型。
 *
 * 录音本体由联通云犀（网侧云录音）产生，本域只保存：
 *   - 索引（recordings.json）：每条通话的元信息 + 本地文件位置
 *   - 会话（session.json）：云犀 H5 的 token / refreshToken
 *   - 旁车（<callId>.json）：该条录音的逐字稿、纪要、待办
 */

/** 一条已归档的通话录音。 */
export interface CallRecording {
  /** 云犀 callId，全局唯一 */
  id: string
  /** 通话开始时间 yyyy-MM-dd HH:mm:ss */
  startTime: string
  /** 呼入 / 呼出 */
  callType: string
  /** 平台打码后的主叫 / 被叫（139****0090） */
  callerNo: string
  calledNo: string
  /** 通话秒数 */
  duration: number
  /** 本地 wav 绝对路径 */
  file: string
  size: number
  sha256: string
  /** 由本机通话记录补全的真实号码与联系人 */
  fullNumber?: string
  contact?: string
  /** 录音类型：通话 / 会议 / 其它 */
  kind?: 'call' | 'meeting' | 'other'
  /** 归档时间 */
  createdAt: string
  /** 与本机通话记录的匹配结果；unmatched=只拿到 callId 时间，方向/号码待补 */
  matchStatus?: 'matched' | 'unmatched' | 'manual'
  /** 与通话记录的时间差（秒），诊断用 */
  matchDelta?: number
  /** 自定义名称（列表/详情/导出优先显示，不改文件名） */
  title?: string
  /** 用户备注（不影响文件名） */
  note?: string
  /** 关联的诉讼案件 / 非诉项目 */
  caseId?: string
  caseName?: string
  /** 已移入回收站（文件在 _trash/ 下，不硬删） */
  deleted?: boolean
  deletedAt?: string
  /** 索引在、文件已不在（保留条目，不静默丢弃） */
  missing?: boolean
  /**
   * 录音来源渠道。新增渠道时**只加枚举不改语义**，UI 侧用 SOURCE_LABEL 出中文徽章。
   * yunxi=云犀（运营商网侧通话录音）viaim=讯飞耳机 icloud=语音备忘录 auday=Auday 设备 local=本地文件
   */
  source?: 'yunxi' | 'viaim' | 'icloud' | 'auday' | 'local'
  /** 转写状态 */
  asr?: 'none' | 'running' | 'done' | 'failed'
  /** 是否已有 AI 纪要 */
  hasSummary?: boolean
  /** 待办条数（纪要里提炼出的） */
  todoCount?: number
}

/** 待办条目（可勾选完成） */
export interface TodoItem {
  text: string
  done?: boolean
}

/** 一条录音的旁车数据（全部由本地 DSH 生成，不经过云犀）。 */
export interface CallDetail {
  id: string
  /** 转写状态 */
  asrStatus?: 'idle' | 'running' | 'done' | 'failed'
  /** 逐字稿正文（本地语音识别） */
  transcript?: string
  /** 纪要状态 */
  sumStatus?: 'idle' | 'running' | 'done' | 'failed'
  /** 纪要正文（本地模型提炼） */
  summary?: string
  /** 从纪要里拆出的待办 */
  todos?: TodoItem[]
  /** 识别来源标注，如「本地 · funasr」「云端 · qwen-audio-3.1-asr-flash」 */
  asrSource?: string
  /** 纪要所用模型 */
  summarySource?: string
  /** 最近一次失败原因 */
  error?: string
  updatedAt?: string
}

/** 云犀账号会话。 */
export interface CallRecSession {
  phone?: string
  token?: string
  refreshToken?: string
  clientId?: string
  loginAt?: string
  refreshedAt?: string
}

/** 面板状态。 */
export interface CallRecStatus {
  logged: boolean
  phone?: string
  lastSyncAt?: string
  count: number
  /** 索引里有、磁盘上找不到文件的条目数 */
  missing?: number
  recordingsDir: string
  /** 识别通道 */
  asrProvider?: 'dsh' | 'whisper'
  /** 是否配置了云端 ASR API（OpenAI 兼容） */
  cloudApiEnabled?: boolean
  /** 首选识别来源 */
  asrPrefer?: 'local' | 'cloud'
}

/** 通用 API 信封（与套件其它域保持一致）。 */
export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: string
}
