import {businessPage,binding,menuGrant,permitted} from '../../runtime/business-file.fixture'
import {readSingleExportLayout} from '@spark-appworks/spark-batch'
import type {PageSelectedFile} from '@spark-appworks/spark-component'
import {expect, it, vi} from 'vitest'
import {topicModels, topicTexts} from '../../structured-config/catalog/formal-topic.fixture'
import {EXCEL_DESIGN, excelDesignModels, designText, EXCEL_DICTIONARY, excelDictionaryReferenceModels} from './excel-import-design.fixture'
import {sourceModels, SOURCE_SCENE} from '../../structured-config/data-code/source-picker/fixture'
import sourceText from '../../../../../config/pages/shared/business-table-selector/pagedata.json?raw'
import dictionaryText from '../../../../../config/pages/data-platform/data-dictionary/pagedata.json?raw'
import {state} from './excel-import-formal-editor.state'
import {installExcelEditorHooks, open, seedLayout, stageOrdinaryEdit} from './excel-import-formal-editor.fixtures'

vi.mock('@spark-appworks/spark-app', async () => {
  const {NativePageRuntimeSession} = await import('../../../../../packages/spark-app/src/router/native-page-runtime-session')
  return {NativePageRuntimeSession, useSystemPageDirtySource: (source: {isDirty: boolean}) => state.dirtySources.push(source)}
})
const scope = vi.hoisted(() => ({tenant:'tenant', digest:'aa'.repeat(32), fail:false, late:false}))
vi.mock('@/platform-adapters/lowcode-http', () => ({
  get lowcodeHttp() {return state.http},
  lowcodeDesignFileUpload: async () => {throw new Error('unexpected upload')},
  lowcodeApi: {session:{get:()=>({identity:{userId:'U1'}})},readRequestScope: () => ({token: 'scope', headers: {'X-AppId': 'D99A1DCE9894698799101EFD70F8FC76','tenant-id':scope.tenant}}), design: {
    async readFileHash(locator: {appType:string; customPath:string; fileName:string}) {
      if (scope.fail) throw Error('download lost')
      if (locator.appType !== 'xlsxtemp' || locator.customPath !== 'xlsxtemp' || !locator.fileName) throw Error('模板路径不能定位')
      if (scope.late) scope.tenant = 'another'
      return scope.digest
    },
  }, dataSpace: {
    get runtime() {return state.runtime}, design: {
      readSpaceDefinition: async ({dataSpaceId}: {dataSpaceId: string}) => ({dataSpaceId, name: 'Excel'}),
      readModelBatch: async ({dataSpaceId, metaNames}: {dataSpaceId: string; metaNames: string[]}) => (dataSpaceId === EXCEL_DESIGN ? excelDesignModels() : dataSpaceId === SOURCE_SCENE ? await sourceModels() : dataSpaceId===EXCEL_DICTIONARY?excelDictionaryReferenceModels():topicModels(dataSpaceId)).filter(model => metaNames.includes(model.metaName)),
      readRelations: async () => [],
    },
  }},
}))
vi.mock('@/platform-adapters/project/project-gateways', () => ({
  createLowcodeProjectGateways: () => ({scenarioViews: {readText: async (id: string) => id === EXCEL_DESIGN ? designText : id === SOURCE_SCENE ? sourceText : id===EXCEL_DICTIONARY?dictionaryText:topicTexts[id] ?? null}}),
}))

installExcelEditorHooks()

const browse = vi.fn<() => Promise<PageSelectedFile[]>>()

function workbook(text='one') {
  const file = new File([text], '订单.xlsx')
  if (!file.arrayBuffer) Object.defineProperty(file, 'arrayBuffer', {value: async () => new TextEncoder().encode(text).buffer})
  return {file, name:file.name, type:file.type, size:file.size, lastModified:file.lastModified}
}

function completeDesign() {
  scope.tenant = 'tenant'
  scope.digest = 'aa'.repeat(32)
  scope.fail = false
  scope.late = false
  browse.mockReset().mockResolvedValue([workbook()])
  const data = state.http.records
  const scheme = data['Base_Import_solution']![0]!
  Object.assign(scheme,{templatePath:'/tenant/xlsxtemp/v1.xlsx', coding:'one', description:null})
  const nodes = data['Base_ImportData_Config']!, fields = data['Base_ImportData_Field']!
  Object.assign(nodes[0]!,{relatedappid:'app',table:'db@order',relatedAppName:null,tableDesc:null,parentField:null,
    parentFieldDesc:null,foreignKeyField:null,foreignKeyFieldDesc:null,filters:null})
  nodes.push({...nodes[0],rowid:'C2',pid:'C1',sheetName:'明细',table:'db@items'})
  Object.assign(fields[0]!,{isReadOnly:0,isDict:0,refTable:null,refTableDesc:null,refDataid:null,textField:null,
    textFieldDesc:null,valueField:null,valueFieldDesc:null,filterField:null,filterValue:null,DesenID:null})
  fields.push({...fields[0],rowid:'F2',configid:'C2',name:'price'})
  const rule = data['Base_Import_Transform_Rule']![0]!
  Object.assign(rule,{description:null,phase:'IMPORT'})
  return {scheme,fields,rule}
}

it('reopens saved declarations for all sheets, detects changes without advancing the original or dispatching', async () => {
  const {scheme,fields,rule} = completeDesign()
  const {wrapper, click} = await open('E1','/editor',browse)
  const see = (text:string) => vi.waitFor(() => expect(wrapper.text()).toContain(text))
  await see('固定导入输入')
  await click('固定导入输入')
  await see('2 个节点、2 条映射、1 条规则')
  await click('复核导入输入')
  await see('上次复核一致')
  fields[1]!['name'] = 'amount'
  rule['enabled'] = 0
  scheme['templatePath'] = '/tenant/xlsxtemp/v2.xlsx'
  browse.mockResolvedValueOnce([workbook('two')])
  await click('复核导入输入')
  await see('工作簿、模板引用、字段映射、转换规则')
  expect(wrapper.get('.excel-input-status').attributes('role')).toBe('alert')
  await click('复核导入输入')
  await see('发现变化：模板引用、字段映射、转换规则')
  await click('解除固定')
  await see('尚未固定')
  expect(state.http.saves).toEqual([])
  expect(state.http.invocations).toEqual([])
})

it('rejects unreadable configuration, cancelled selection and unsaved changes', async () => {
  completeDesign()
  const f = await open('E1','/editor',browse)
  const see = (text:string) => vi.waitFor(() => expect(f.wrapper.text()).toContain(text))
  await see('固定导入输入')
  state.http.hiddenFieldsById['Base_ImportData_Field'] = {F2:['name']}
  await f.click('固定导入输入')
  await see('字段不可读或缺失')
  state.http.hiddenFieldsById = {}
  browse.mockResolvedValueOnce([])
  await f.click('固定导入输入')
  await see('尚未固定')
  await f.click('固定导入输入')
  await see('2 个节点、2 条映射、1 条规则')
  await stageOrdinaryEdit(f, 'Base_ImportData_Config')
  await see('请先保存或取消修改')
  expect(f.wrapper.get('.excel-input-status').attributes('role')).toBe('status')
  await f.click('复核导入输入')
  expect(browse).toHaveBeenCalledTimes(3)
  expect(state.http.saves).toEqual([])
})

it('rejects same-path template byte changes, unreadable templates and unlocatable paths', async () => {
  const {scheme} = completeDesign()
  const {wrapper, click} = await open('E1','/editor',browse)
  const see = (text:string) => vi.waitFor(() => expect(wrapper.text()).toContain(text))
  await see('固定导入输入')
  await click('固定导入输入')
  await see('已固定')
  scope.digest = 'bb'.repeat(32)
  await click('复核导入输入')
  await see('发现变化：模板内容')
  scope.fail = true
  await click('复核导入输入')
  await see('模板不可读')
  scope.fail = false
  scheme['templatePath'] = '/v1.xlsx'
  await click('复核导入输入')
  await see('模板路径不能定位')
  expect(wrapper.text()).toContain('已固定')
  expect(state.http.saves).toEqual([])
})

it('does not apply a late template digest after the original tenant has changed', async () => {
  completeDesign()
  const f = await open('E1','/editor',browse)
  await vi.waitFor(() => expect(f.wrapper.text()).toContain('固定导入输入'))
  scope.late = true
  await f.click('固定导入输入')
  await vi.waitFor(() => expect(f.wrapper.text()).toContain('原执行域已失效'))
  expect(f.wrapper.text()).not.toContain('已固定 订单.xlsx')
  expect(state.http.saves).toEqual([])
})

it('does not query the new tenant or apply a late file selection to it', async () => {
  completeDesign()
  const f = await open('E1','/editor',browse)
  await vi.waitFor(() => expect(f.wrapper.text()).toContain('固定导入输入'))
  const reads = state.http.reads.length
  browse.mockImplementationOnce(async () => {
    scope.tenant = 'another'
    return [workbook()]
  })
  await f.click('固定导入输入')
  await vi.waitFor(() => expect(f.wrapper.text()).toContain('原执行域已失效'))
  expect(f.wrapper.text()).not.toContain('已固定 订单.xlsx')
  expect(state.http.reads).toHaveLength(reads)
  expect(state.http.saves).toEqual([])
})

it('uploads only an explicitly rechecked workbook for the selected layout and recovers from a failed preview', async () => {
  completeDesign()
  const text = seedLayout().replace('"enabled":false', '"enabled":true')
  const nodes = state.http.records['Base_ImportData_Config']!
  nodes.pop()
  nodes[0]!['sheet_layout_json'] = text
  const request = state.http.request.bind(state.http)
  const uploads:FormData[] = []
  vi.spyOn(state.http, 'request').mockImplementation(async config => {
    if (config.url !== '/api/File/excel-transform/layout/preview') return request(config)
    if (!(config.data instanceof FormData)) throw Error('expected multipart')
    uploads.push(config.data)
    return uploads.length === 1 ? {Code:500} : {Code:200,Result:{gridRowCount:6,sourceRowCount:6,truncated:false,
      sections:[{}],highlights:[{row:4,col:0,role:'list',field:'code'}],tableLists:{detail:[{}]},messages:['layout.version=3']}}
  })
  const {wrapper,click} = await open('E1','/editor',browse)
  const see = (text:string) => vi.waitFor(() => expect(wrapper.text()).toContain(text))
  await see('固定导入输入')
  await click('固定导入输入')
  await see('已固定')
  await wrapper.get('.el-tree-node__content').trigger('click')
  await vi.waitFor(() => expect(wrapper.findAll('button').find(button => button.text() === '上传并预检当前版式')?.attributes('disabled')).toBeUndefined())
  browse.mockResolvedValueOnce([workbook('different')])
  await click('上传并预检当前版式')
  await see('发现变化')
  expect(uploads).toHaveLength(0)
  await click('上传并预检当前版式')
  await see('未取得有效响应')
  await click('上传并预检当前版式')
  await see('扫描明细行号 5，解析明细 1 条')
  expect(uploads).toHaveLength(2)
  expect(uploads[1]?.get('sheetIndex')).toBe('0')
  expect(uploads[1]?.get('layoutJson')).toBe(text)
  expect(uploads[1]?.get('file')).toBeInstanceOf(File)
  expect(state.http.saves).toEqual([])
})

it('sends only selected detail rows and projected rules on explicit trial and discards a late response', async () => {
  const {scheme} = completeDesign()
  scheme['transform_enabled'] = 1
  const text = seedLayout().replace('"enabled":false', '"enabled":true')
  const nodes = state.http.records['Base_ImportData_Config']!
  nodes.pop()
  nodes[0]!['sheet_layout_json'] = text
  const detail = String(readSingleExportLayout(text)?.detailTable['id'])
  const request = state.http.request.bind(state.http)
  const trials: unknown[] = []
  vi.spyOn(state.http, 'request').mockImplementation(async config => {
    if (config.url === '/api/File/excel-transform/layout/preview') return {Code:200,Result:{
      gridRowCount:6,sourceRowCount:6,truncated:false,sections:[{}],messages:['layout.version=3'],
      highlights:[{row:4,col:0,role:'list',field:'code'}],tableLists:{[detail]:[{code:'item'}]},tableForms:{other:{title:'hidden'}},
    }}
    if (config.url !== '/api/File/excel-transform/preview') return request(config)
    trials.push(config.data)
    if (trials.length === 2) scope.tenant = 'other'
    return {Code:200,Result:{sourceRowCount:1,outputRowCount:0,rows:[],errors:[{ruleId:'R1',sourceRow:1,message:'private'}]}}
  })
  const {wrapper,click} = await open('E1','/editor',browse)
  const see = (text:string) => vi.waitFor(() => expect(wrapper.text()).toContain(text))
  await see('固定导入输入')
  await click('固定导入输入')
  await see('已固定')
  await wrapper.get('.el-tree-node__content').trigger('click')
  await vi.waitFor(() => expect(wrapper.findAll('button').find(button => button.text() === '上传并试算明细规则')?.attributes('disabled')).toBeUndefined())
  await click('上传并预检当前版式')
  await see('扫描明细行号 5')
  expect(trials).toHaveLength(0)
  await click('上传并试算明细规则')
  await see('明细 #1 / 规则 R1')
  expect(wrapper.text()).not.toContain('private')
  expect(trials).toEqual([{rows:[{code:'item'}],rules:[expect.objectContaining({id:'R1',config_id:'C1'})]}])
  expect(JSON.stringify(trials)).not.toContain('description')
  await click('上传并试算明细规则')
  await vi.waitFor(() => expect(trials).toHaveLength(2))
  await vi.waitFor(() => expect(wrapper.text()).not.toContain('明细 #1 / 规则 R1'))
  scope.tenant = 'tenant'
  expect(state.http.saves).toEqual([])
})

it.each(['success','error'])('rechecks the order and refuses conflicting import receipts (%s) without replay',async type=>{
  completeDesign()
  for (const node of state.http.records['Base_ImportData_Config']!) node['relatedappid']='D99A1DCE9894698799101EFD70F8FC76'
  const order={schemeId:'E1',params:'{"p":1}',values:'{"dict":{"v":1}}',assertCurrent:vi.fn(),claim:vi.fn()}
  const {wrapper,click}=await open('E1','/editor',{browseFiles:browse,importOrder:order})
  await vi.waitFor(()=>expect(wrapper.text()).toContain('固定导入输入'))
  expect(wrapper.text()).not.toContain('按原方案正式导入')
  await click('固定导入输入')
  await vi.waitFor(()=>expect(wrapper.text()).toContain('按原方案正式导入'))
  const request=state.http.request.bind(state.http)
  const form: FormData[]=[]
  const spy=vi.spyOn(state.http,'request').mockImplementation(async config=>{
    if (config.url !== '/api/File/importExcel') return request(config)
    config.onTransportAttempt?.(true)
    if (config.data instanceof FormData) form.push(config.data)
    return {Code:200,Type:type,Message:'导入成功'}
  })
  try {
    await click('按原方案正式导入')
    await vi.waitFor(()=>expect(wrapper.text()).toContain(type==='success'?'批次未定位':'禁止重发'))
    expect(form).toHaveLength(1)
    expect(form[0]?.get('encodingId')).toBe('E1')
    expect(form[0]?.get('values')).toBe(order.values)
    expect(form[0]?.get('params')).toBe(order.params)
    expect(form[0]?.get('upCtrl_Input')).toBeInstanceOf(File)
    expect(wrapper.text()).not.toContain('按原方案正式导入')
  } finally {spy.mockRestore()}
})

it.each(['accepted','revoked','wrongApp','cancel','changed','switchRow'])('published workbook action %s uses the original scheme and user',async mode=>{
  completeDesign()
  const projectId='D99A1DCE9894698799101EFD70F8FC76'
  const nodes=state.http.records['Base_ImportData_Config']!
  for (const node of nodes) node['relatedappid']=projectId
  if(mode==='wrongApp')nodes[1]!['relatedappid']='other'
  let checks=0
  const posted:FormData[]=[]
  const request=state.http.request.bind(state.http)
  const spy=vi.spyOn(state.http,'request').mockImplementation(async config=>{
    if(config.url === `/api/FormDesign/menus/withPermissions/${projectId}/U1`){
      checks++
      return menuGrant({...permitted,hasPermission:mode!=='revoked'||checks===1})
    }
    if(config.url !== '/api/File/importExcel')return request(config)
    config.onTransportAttempt?.(true)
    if(config.data instanceof FormData)posted.push(config.data)
    return {Code:200,Type:'success',Message:'导入成功'}
  })
  const showConfirm=vi.fn(async()=>true)
  const f=await businessPage({projectId,command:'business.importExcel',input:{...binding,schemeId:'E1',paramsField:'params',valuesField:'values'},
    ui:{browseFiles:browse,showConfirm,downloadFile:vi.fn()}})
  try{
    showConfirm.mockImplementation(async()=>{
      if(mode==='switchRow')f.view.setCurrentRow(f.view.rows[1]!)
      if(mode==='changed')nodes[1]!['sheetName']='changed'
      return mode!=='cancel'
    })
    if(mode==='accepted'){
      await expect(f.run()).resolves.toContain('批次未定位')
      expect(posted[0]?.get('encodingId')).toBe('E1')
      expect(posted[0]?.get('params')).toBe('{"p":1}')
      expect(posted[0]?.get('values')).toBe('{"dict":{"v":1}}')
      await expect(f.run()).rejects.toThrow('禁止重发')
    }else await expect(f.run()).rejects.toThrow()
    expect(checks).toBe(mode==='accepted'||mode==='revoked'?2:1)
    expect(posted).toHaveLength(mode==='accepted'?1:0)
  } finally {spy.mockRestore();f.runtime.dispose()}
})
