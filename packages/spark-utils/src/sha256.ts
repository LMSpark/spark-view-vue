/**
 * @module @spark-appworks/spark-utils:sha256
 * 职责：对 UTF-8 文本和文件原始字节计算 SHA-256 小写十六进制摘要。
 * 边界：仅取传入视图内的字节做浏览器 WebCrypto 摘要，不规范化文本、不缓存结果，也不决定摘要用于何种证明。
 * AI用途：排查发布证明或工具文件摘要为何不一致时，按文本原值确认摘要编码规则（UTF-8 → SHA-256 → 小写 hex）。
 */

/** 按 UTF-8 文本或二进制视图的精确范围计算摘要，二进制内容不经过解码。 */
export async function sha256(input: string | Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
