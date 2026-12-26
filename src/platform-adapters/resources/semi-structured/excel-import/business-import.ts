/**
 * @module app:resources/semi-structured/excel-import/business-import
 * 职责：从业务页的一次明确选行进入已保存方案，选择工作簿后核对和提交。
 * 边界：使用原目录和配置场景，不载入设计器 UI，不猜日志键。
 * AI用途：两次读取用同一工作簿、原业务参数和外部值，确认后重查本人许可。
 */
import {NativePageRuntimeSession} from '@spark-appworks/spark-app'
import type {PageRuntime} from '@spark-appworks/spark-project-model'
import type {BusinessFileCall} from '../../shared/business-file-host'
import {LowcodeExcelImport} from './resource'
import {reviewExcelInput} from './input-review'
import {submitExcelImport} from './import-command'

/** 在业务调用拥有的临时配置实例中核对当前保存的方案。 */
export async function importBusinessWorkbook(call:BusinessFileCall) {
  const {projectId, options, read, ui, check, verify, claim} = call
  const schemeId = options('schemeId')
  const order = {schemeId, params:read('paramsField'), values:read('valuesField'), assertCurrent:check, claim}
  await verify()
  const selected = await ui.browseFiles({title:'选择本次业务导入工作簿',accept:'.xls,.xlsx',multiple:false})
  check()
  if (!selected.length) throw Error('已取消选件，未导入')
  const file = selected[0]?.file
  if (!file || selected.length !== 1) throw Error('请只选择一个工作簿')
  const catalogId = LowcodeExcelImport.navigationScenarioId, designId = LowcodeExcelImport.designScenarioId
  const session = new NativePageRuntimeSession()
  const page: PageRuntime = session.acquire({
    targetId:schemeId,
    pageId:'excel-import-editor-page', scenarioIds:[catalogId,designId],
    scenarioInputs:{[catalogId]:{importConfigId:schemeId},[designId]:{importConfigId:schemeId}},
    loadScenario:async id=>{
      check()
      LowcodeExcelImport.designProject(projectId)
      if (id === catalogId) return LowcodeExcelImport.loadCatalog(id,projectId)
      if (id === designId) return LowcodeExcelImport.loadEditor(id,()=>page)
      throw Error('非本次业务导入配置场景')
    },
  })
  try {
    await page.load()
    check()
    const catalog = page.getDataSet(catalogId), design = page.getDataSet(designId)
    if (!catalog || !design) throw Error('未装配原导入方案')
    const input = {catalog,design,schemeId,file,check,runtime:{params:order.params,values:order.values}}
    const first = await reviewExcelInput({...input,original:undefined})
    check()
    if (!await ui.showConfirm(`业务行 ${call.rowId}，方案 ${schemeId}，工作簿 ${file.name}，共 ${first.nodes} 个节点。确认正式导入？`,'正式导入')) {
      throw Error('已取消，未导入')
    }
    check()
    const second = await reviewExcelInput({...input,original:first.baseline,submit:true})
    if (!second.prepared) throw Error('未能复核原方案和工作簿')
    await verify()
    return await submitExcelImport(order,second.prepared,{scenarioId:designId,check})
  } finally {session.dispose()}
}
