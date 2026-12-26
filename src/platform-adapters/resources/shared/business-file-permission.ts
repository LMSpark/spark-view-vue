/**
 * @module app:resources/shared/business-file-permission
 * 职责：通过正式功能标签查询核对本人的单个发布动作。
 * 边界：菜单存在、默认权限和标签文案均不授予动作，业务对象另由原查询核对。
 * AI用途：只按节点、空间和标签三键读取，命中即止，不合并不同页的权限。
 */
import {DataSet, bindDataSetReadonlyCommandQuery, ensureDataSetResourceView} from '@spark-appworks/spark-data'
import {isRecord} from '@spark-appworks/spark-utils'
import {fingerprint} from '../../api/request-input-shared'
import {lowcodeApi, lowcodeHttp} from '../../lowcode-http'

/** 主场景与正式节点来自应用壳。标签键只能来自已验明的发布动作。 */
type GrantTarget = Readonly<{
  /** 本次应用。 */
  projectId: string
  /** 当前个人入口。 */
  nodeId: string
  /** 当前入口的主数据空间。 */
  scenarioId: string
  /** 发布声明中的正式功能标签主键。 */
  tagId: string
  /** 每次异步前后复核原发布和业务行。 */
  check(): void
}>

/** 只返回符合单个动作的有效结果。不能以 hasPermission 覆盖已停用的授权。 */
export function captureBusinessFilePermission(target: GrantTarget) {
  const {projectId, nodeId, scenarioId, tagId} = target
  const scope = lowcodeApi.readRequestScope()
  const user = lowcodeApi.session.get()?.identity.userId
  const identity = fingerprint(scope)
  if (!scope.token || !scope.headers['tenant-id'] || projectId !== scope.headers['X-AppId'] ||
    !user || [user,projectId,nodeId,scenarioId,tagId].some(id => !id.trim() || id !== id.trim() || /[/\\?#]/.test(id) || id === '.' || id === '..')) {
    throw Error('文件动作缺少原登录人或执行域')
  }
  const check = () => {
    target.check()
    if (fingerprint(lowcodeApi.readRequestScope()) !== identity || lowcodeApi.session.get()?.identity.userId !== user) {
      throw Error('文件动作的原登录人或应用已变化')
    }
  }
  const read = async () => {
    const size = 20
    let total: number | undefined
    for (let index = 1; ; index++) {
      check()
      const body = await lowcodeHttp.request<unknown>({
        method:'POST', url:`/api/FormDesign/menus/withPermissions/${encodeURIComponent(projectId)}/${encodeURIComponent(user)}`,
        headers:scope.headers, data:{index,size}, retry:0, cache:false, meta:{rawEnvelope:true},
      })
      check()
      if (!isRecord(body) || body['Code'] !== 200 || (body['Type'] !== undefined && body['Type'] !== 'success')
        || !isRecord(body['Result'])) throw Error('未取得本人功能标签')
      const {Count:count,Items:items} = body['Result']
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || (total !== undefined && count !== total)
        || !Array.isArray(items) || items.length !== Math.min(size,count-(index-1)*size)) throw Error('功能标签分页结果不完整')
      total = count
      const matches = items.filter(item => isRecord(item) && item['rowid'] === nodeId)
      if (matches.length === 0 && index * size < count) continue
      const item: unknown = matches[0]
      if (matches.length !== 1 || !isRecord(item) || item['conid'] !== scenarioId || !Array.isArray(item['permCodes'])) {
        throw Error('当前节点或业务空间不匹配')
      }
      const tags = item['permCodes'].filter(entry => isRecord(entry) && entry['rowid'] === tagId)
      const tag: unknown = tags[0]
      if (tags.length !== 1 || !isRecord(tag) || tag['hasPermission'] !== true || tag['status'] !== 1) {
        throw Error('本人未取得该文件动作的有效功能标签')
      }
      return [{tagId}]
    }
  }
  const verify = async () => {
    check()
    const ds = DataSet.fromJson({scenarioId,tables:{}})
    try {
      const resource = {resourceType:'command',resourceId:'form.permissionMenus'} as const
      const view = ensureDataSetResourceView({dataSet:ds,tableName:'BusinessFilePermission',resource,columns:[{name:'tagId',primary:true}]})
      view.queryConfig = {...view.queryConfig,pagination:'none'}
      bindDataSetReadonlyCommandQuery(view,{resource,guard:check,derivedQueries:'bound-view-only',loadRows:read})
      const result = await view.requestRefresh({defer:false})
      check()
      if (view.loadingError) throw view.loadingError
      const row = view.rows[0]
      if (result.refreshStatus !== 'read' || !row || view.rows.length !== 1 || row['tagId'] !== tagId) throw Error('未确认本人文件动作')
      view.captureReadRow(row,['tagId'])()
    } finally {ds.destroy()}
  }
  return {check,verify}
}
