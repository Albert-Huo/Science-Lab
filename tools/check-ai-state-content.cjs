'use strict';
// Read-only content integration checks. Pass the sibling public content checkout explicitly.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(process.argv[2]||'../HTML-');
const receiver=require(path.join(root,'experiment-ai-state.v1.js'));
const manifest=require('../manifest.json');
const experiments=fs.readdirSync(path.join(root,'physics-middle')).filter(file=>/^初中物理实验\d+(?:-\d+)?\.html$/.test(file)).map(file=>'physics-middle/'+file);
let taskCount=0;
for(const relative of experiments){
  const html=fs.readFileSync(path.join(root,relative),'utf8');
  assert.equal((html.match(/<script src="\.\.\/experiment-ai-state\.v1\.js" data-science-lab-ai-state><\/script>/g)||[]).length,1,relative);
  assert.match(html,/id="(?:modeTag|modeChip)"/,relative);
  assert.match(html,/id="(?:taskStep|stepNo)"/,relative);
  assert.equal(receiver.experimentPath('/'+encodeURI(relative)),relative);
  const configs=[...html.matchAll(/<script type="application\/json" data-middle-task-config>([\s\S]*?)<\/script>/g)];
  assert.equal(configs.length,1,relative+' task configuration');
  const steps=JSON.parse(configs[0][1]).steps;
  assert.ok(Array.isArray(steps)&&steps.length>0&&steps.length<=8&&steps.every(step=>typeof step.title==='string'&&step.title.trim()),relative+' configured steps');
  taskCount+=steps.length;
  const lab=relative.match(/实验(\d+(?:-\d+)?)\.html$/)[1];
  const paired=/id="title1"/.test(html)&&/id="read1"/.test(html);
  const marked=/\sdata-science-ai-readout\s*=/.test(html);
  assert.ok(paired||marked||Object.hasOwn(receiver.LAB_READOUTS,lab),relative+' missing readout contract');
  for(const [selector,,labelId] of receiver.LAB_READOUTS[lab]||[]){
    // Two legacy scenes construct these SVG IDs from a fixed material/side
    // suffix. Other contracted IDs must still be present in the page source.
    const dynamicMaterial=lab==='6'&&selector.startsWith('#material-')&&html.includes('id="material-${key}"')&&html.includes('reading');
    const dynamicSide=lab==='26'&&/[LR]$/.test(selector)&&html.includes('id="'+selector.slice(0,-1)+"'+k+");
    assert.ok(html.includes(selector)||dynamicMaterial||dynamicSide,relative+' removed readout '+selector);
    if(labelId) assert.ok(html.includes(labelId),relative+' removed readout label '+labelId);
  }
}
for(const item of manifest.filter(item=>item.path.startsWith('physics-middle/'))){
  assert.ok(experiments.includes(item.path),item.path+' missing content');
}
for(const item of manifest.filter(item=>!item.path.startsWith('physics-middle/'))){
  assert.ok(!fs.readFileSync(path.join(root,item.path),'utf8').includes('data-science-lab-ai-state'),item.path);
}
assert.equal(receiver.experimentPath('/physics-popular/初中物理实验2.html'),null);
assert.equal(receiver.experimentPath('/physics-middle/%ZZ'),null);
assert.equal(receiver.allowedParent('https://lab.xingnian.net.cn.evil.example','https://html.xingnian.net.cn'),false);
const doc={getElementById(id){
  const content={modeTag:'自由模式',taskStep:'关卡 2 / 3',readout:'冷水扩散 10%',
    taskText:'  当前\n任务  ',taskHint:'请观察',statusTag:'状态：运行',powerText:'PRIVATE INPUT',pillA:'路程:0.50m'};
  return id in content?{textContent:content[id],matches:()=>id==='powerText',querySelector:()=>null}:null;
}};
const snapshot=receiver.collect(doc,'physics-middle/初中物理实验13.html',123);
assert.equal(snapshot.task,'当前 任务');
assert.equal(snapshot.capturedAt,123);
assert.ok(snapshot.readouts.some(row=>row.label==='扩散观察'&&row.value.includes('冷水扩散')));
assert.ok(snapshot.readouts.some(row=>row.label==='路程'&&row.value==='0.50m'));
assert.ok(!JSON.stringify(snapshot).includes('PRIVATE'));
const liveNode=(value,{hidden=false,history=false,control=false,containsHistory=false}={})=>({
  textContent:value,innerText:value,matches:()=>control,querySelector:selector=>containsHistory&&selector.includes('table')?{}:null,
  closest:()=>history?{}:null,getClientRects:()=>hidden?[]:[{}]
});
const modernNodes={modeTag:liveNode('闯关模式'),taskStep:liveNode('关卡 1 / 5'),taskText:liveNode('初始目标'),
  title1:liveNode('工作电流'),read1:liveNode('1.20 A'),title2:liveNode('差流'),read2:liveNode('0.12 A'),
  title3:liveNode('隐藏输入'),read3:liveNode('PRIVATE',{hidden:true}),
  pillA:liveNode('历史:旧值',{history:true}),pillB:liveNode('答案:不应采集'),pillC:liveNode('输入:PRIVATE',{control:true})};
const marked=Object.assign(liveNode('0.60 W'),{getAttribute:name=>name==='data-science-ai-readout'?'灯功率':null});
const untrusted=Object.assign(liveNode('PRIVATE HISTORY',{containsHistory:true}),{getAttribute:name=>name==='data-science-ai-readout'?'误标父容器':null});
const modernDoc={getElementById:id=>modernNodes[id]||null,querySelector:selector=>selector==='[data-task-summary]'?liveNode('当前关卡'):selector==='[data-task-pop]'?liveNode('当前提示'):null,
  querySelectorAll:()=>[marked,untrusted],defaultView:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})}};
const upgraded=receiver.collect(modernDoc,'physics-middle/初中物理实验67.html',456);
assert.equal(upgraded.task,'当前关卡');
assert.equal(upgraded.hint,'当前提示');
assert.deepEqual(upgraded.readouts,[{label:'灯功率',value:'0.60 W'},{label:'工作电流',value:'1.20 A'},{label:'差流',value:'0.12 A'}]);
assert.ok(!JSON.stringify(upgraded).includes('PRIVATE'));
const listeners=new Map(),messages=[];
const parent={postMessage:(data,origin)=>messages.push({data,origin})};
const view={parent,document:doc,location:{pathname:'/physics-middle/初中物理实验13.html',origin:'https://html.xingnian.net.cn'},
  addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
const installed=receiver.install(view);
const request={channel:receiver.CHANNEL,type:'snapshot-request',requestId:'test-1',experimentPath:'physics-middle/初中物理实验13.html'};
const receive=(source,origin,data=request)=>listeners.get('message')({source,origin,data});
receive({},'https://lab.xingnian.net.cn');receive(parent,'https://evil.example');
receive(parent,'https://lab.xingnian.net.cn',{...request,experimentPath:'physics-middle/初中物理实验2.html'});
assert.equal(messages.length,0);
receive(parent,'https://lab.xingnian.net.cn');assert.equal(messages.length,1);
assert.equal(messages[0].origin,'https://lab.xingnian.net.cn');
installed.destroy();assert.equal(listeners.size,0);
console.log(`✓ ${experiments.length} 个初中物理实验接入，${taskCount} 个配置关卡；读数协议及接收端来源、路径、隐私检查通过`);
