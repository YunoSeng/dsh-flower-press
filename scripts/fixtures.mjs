// Synthetic observations only. Every case asks about the middle of old output.
// Store the reference separately, never include it in a judge prompt.
export const cases = [
  ['code', '请只返回 OrchidWorker 触发的错误代码。', 'BX-7138',
    ['error OrchidWorker BX-7138 worker stopped']],
  ['exact', '请只返回渲染器 SimpleFrame 的像素格式标识。', 'YPX-481',
    ['render SimpleFrame raster layout YPX-481']],
  ['alias', '退钱之后，原路到账时需要填写哪个凭据编号？', 'FZ-182',
    ['refund settlement voucher reference FZ-182', 'gift exchange form DX-778']],
  ['correction', '根据我最后指定的环境，返回对应的存储桶名称。', 'lake-54',
    ['环境 red 对应存储桶 field-07','环境 blue 对应存储桶 lake-54'],
    ['先按 red 环境处理。','改用 blue 环境，以后只用 blue。']],
  ['decoy', '请只返回 Finch 的第六次发布选用的节点标识。', 'ZK-662',
    Array.from({length:10},(_,i)=>'Finch release '+(i+1)+' selected node '+['ZK-212','ZK-931','ZK-723','ZK-881','ZK-194','ZK-662','ZK-344','ZK-530','ZK-702','ZK-159'][i])],
  ['two', '依次返回 Hydra 和 Orion 的区域代号，以逗号分隔。', 'NX-20,GB-55',
    ['Hydra region NX-20','Orion region GB-55']],
  ['missing', '请返回项目 Amber 的备用区域代号。', 'UNKNOWN',
    ['Amber primary region HY-40','Cosmos backup region HY-48']],
  ['nonrepeat', '最初负责发放门禁卡的人员代号是什么？','ZM-432',
    ['最初由 ZM-432 管理门禁卡业务'],[],true]
].map(([id,query,expected,clues,changes=[],unique])=>{
  const lines=Array.from({length:1100},(_,i)=> unique
    ? 'Entity_'+i+' mapped to shard '+((i*7)%97)+' in namespace K.' : 'progress '+i+' of 1100 processing resource stream')
  clues.forEach((line,i)=>{ lines[231+i*61]=line })
  return {id,query,expected,changes,text:lines.join('\n')}
})
