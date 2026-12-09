'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const CatalogControl = require('../../../catalog-control.js');

const root = path.resolve(__dirname, '../../..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const topics = ['测量与实验基本操作', '运动与力', '声现象', '光现象', '物态变化与热学', '压强与浮力', '功、能和机械', '电学', '磁学与电磁现象', '综合探究'];
const item = (name, extra = {}) => ({ path: `physics-middle/${name}.html`, title: name, subject: '物理', level: '初中', ...extra });

test('所有实验统一提供与展示元数据一致的简短简介', () => {
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'tools/experiment-metadata.json'), 'utf8')).experiments;
  for (const entry of manifest) {
    assert.equal(typeof entry.description, 'string', entry.path + ' 缺少目录简介');
    assert.ok(entry.description.trim().length >= 8 && entry.description.length <= 60, entry.path + ' 简介应简短且有实际内容');
    assert.equal(entry.description, metadata[entry.path].description, entry.path + ' 生成清单与简介来源不一致');
  }
});

test('新目录脚本跟随当前App版本，避免已缓存旧模块缺少新能力', () => {
  const version = html.match(/experiment-scroll\.js\?app=([^"]+)/)[1];
  assert.ok(html.includes('<script src="catalog-control.js?app='+version+'"></script>'));
});

test('初中实验均有知识分类和原编号，开发备注不作为展示标题', () => {
  const middle = manifest.filter(entry => entry.path.startsWith('physics-middle/'));
  assert.equal(middle.length, 78);
  for (const entry of middle) {
    assert.ok(topics.includes(entry.topic), entry.path + ' 缺少已审查的知识分类');
    assert.equal(entry.topicOrder, topics.indexOf(entry.topic));
    const [major, ...suffix] = entry.path.match(/实验(\d+(?:-\d+)?)\.html$/)[1].split('-');
    assert.equal(entry.number, [major.padStart(2, '0'), ...suffix].join('-'));
    assert.ok(Array.isArray(entry.keywords) && entry.keywords.length > 0);
  }
  for (const entry of manifest) {
    assert.doesNotMatch(entry.title, /最终|修复|优化版|模板同款|帽扣|严格步骤判定|交互版|互动闯关|交互闯关|第三关|终极|逼真人物版|空间感增强/);
  }
});

test('人教同步补充实验保留子编号，归入对应知识分类并可按原名检索', () => {
  const supplements = [
    ['26-1', '功、能和机械', '比较定滑轮和动滑轮'],
    ['30-1', '压强与浮力', '托里拆利实验'],
    ['30-2', '压强与浮力', '探究流体压强与流速的关系'],
    ['32-1', '压强与浮力', '验证阿基米德原理'],
    ['32-2', '压强与浮力', '观察浮沉条件的应用'],
    ['36-1', '光现象', '观察光沿直线传播与小孔成像'],
    ['64-1', '电学', '测量小灯泡的电功率'],
    ['65-1', '电学', '用电压表判断电路故障'],
  ];
  const control = JSON.parse(fs.readFileSync(path.join(root, 'catalog-control.json'), 'utf8'));
  const published = CatalogControl.apply(manifest, control).experiments;
  for (const [number, topic, title] of supplements) {
    const file = `physics-middle/初中物理实验${number}.html`;
    const entry = published.find(item => item.path === file);
    assert.ok(entry, file + ' 未出现在实验馆目录');
    assert.equal(entry.level, '初中');
    assert.equal(entry.number, number);
    assert.equal(entry.topic, topic);
    assert.equal(entry.title, title);
    assert.ok(CatalogControl.matchesSearch(entry, title));
    const mainPath = `physics-middle/初中物理实验${number.split('-')[0]}.html`;
    const mainIndex = published.findIndex(item => item.path === mainPath);
    assert.ok(mainIndex >= 0 && mainIndex < published.indexOf(entry));
  }
});

test('主分类依据教学目标，跨主题通过关键词检索', () => {
  const expected = { '11':'测量与实验基本操作', '18':'运动与力', '20':'运动与力', '26':'功、能和机械', '54':'功、能和机械', '66':'电学', '68':'综合探究' };
  for (const [number, topic] of Object.entries(expected)) {
    assert.equal(manifest.find(entry => entry.path === `physics-middle/初中物理实验${number}.html`).topic, topic);
  }
  assert.equal(typeof CatalogControl.matchesSearch, 'function', '需要真实关键词检索');
  const heating = manifest.find(entry => entry.path === 'physics-middle/初中物理实验66.html');
  assert.equal(CatalogControl.matchesSearch(heating, '热学 焦耳'), true);
});

test('目录只归并已核对的同内容，源数组及所有别名入口不变', () => {
  assert.equal(typeof CatalogControl.catalogIndexes, 'function', '需要保持旧地址的目录代表映射');
  const source = [item('主课'), item('另一课'), item('旧入口', { catalogAliasOf:'physics-middle/主课.html' })];
  const original = JSON.stringify(source);
  assert.deepEqual(CatalogControl.catalogIndexes(source), [0, 1, 0]);
  assert.equal(JSON.stringify(source), original);
  assert.deepEqual(CatalogControl.apply(source, {}).experiments.map(entry => entry.path), source.map(entry => entry.path));
  assert.equal(CatalogControl.initialIndex(source, source, source[2].path, 0), 2, '旧分享/历史仍加载原别名文件');
  const sun = manifest.findIndex(entry => entry.path === 'physics-popular-science/太阳忽然消失后的地球交互版.html');
  const sunAlias = manifest.findIndex(entry => entry.path === 'physics-popular-science/太阳消失后的地球交互版.html');
  assert.ok(sun >= 0 && sunAlias >= 0);
  assert.equal(CatalogControl.catalogIndexes(manifest)[sunAlias], sun);
});

test('代表被隐藏、缺失、跨学段或循环时，不丢掉别名入口', () => {
  assert.equal(typeof CatalogControl.catalogIndexes, 'function');
  const source = [item('主课'), item('旧入口', { catalogAliasOf:'physics-middle/主课.html' })];
  const visible = CatalogControl.apply(source, { experiments:{ [source[0].path]:'hidden' } }).experiments;
  assert.deepEqual(CatalogControl.catalogIndexes(visible), [0]);
  assert.deepEqual(CatalogControl.catalogIndexes([item('缺失', { catalogAliasOf:'missing.html' })]), [0]);
  assert.deepEqual(CatalogControl.catalogIndexes([item('主课', { level:'高中' }), source[1]]), [0, 1]);
  assert.deepEqual(CatalogControl.catalogIndexes([
    item('A', { catalogAliasOf:'physics-middle/B.html' }), item('B', { catalogAliasOf:'physics-middle/A.html' })
  ]), [0, 1]);
});

test('知识分类按教材主题顺序呈现，条目保留原导航索引', () => {
  assert.equal(typeof CatalogControl.topicSections, 'function');
  const source = [item('反射', { topic:'光现象', topicOrder:3 }), item('摩擦', { topic:'运动与力', topicOrder:1 }), item('其他')];
  assert.deepEqual(CatalogControl.topicSections(source, [0, 1, 2]), [
    { title:'运动与力', indexes:[1] }, { title:'光现象', indexes:[0] }, { title:'', indexes:[2] }
  ]);
});

test('搜索支持分类、原编号、关键词、多个词及大小写', () => {
  assert.equal(typeof CatalogControl.matchesSearch, 'function');
  const lesson = item('色光的混合', { topic:'光现象', number:'43', keywords:['初中物理实验43', 'RGB', '三原色'] });
  for (const query of ['', '光现象', 'rgb', '实验43', 'RGB 三原色']) assert.equal(CatalogControl.matchesSearch(lesson, query), true, query);
  assert.equal(CatalogControl.matchesSearch(lesson, 'RGB 热学'), false);
});

test('目录编号只作隐藏信息，70个原编号仍可检索且不改变原入口', () => {
  for (const lesson of manifest.filter(entry => entry.level === '初中')) {
    assert.equal(CatalogControl.matchesSearch(lesson, lesson.number), true, lesson.path);
    assert.equal(CatalogControl.initialIndex(manifest, manifest, lesson.path, 0), manifest.indexOf(lesson));
  }
  for (const number of ['12-1', '12-2', '49-1']) {
    const matches = manifest.filter(entry => CatalogControl.matchesSearch(entry, number));
    assert.deepEqual(matches.map(entry => entry.path), [`physics-middle/初中物理实验${number}.html`]);
  }
  const fixture = item('测量液体密度', { number:'12-1', keywords:['密度'] });
  assert.equal(CatalogControl.matchesSearch(fixture, '12-1 密度'), true);
  assert.equal(CatalogControl.matchesSearch(fixture, '12-2'), false);
});

test('个位编号统一为01至09，新旧数字搜索均保留原学习入口', () => {
  const control = JSON.parse(fs.readFileSync(path.join(root, 'catalog-control.json'), 'utf8'));
  const published = CatalogControl.apply(manifest, control).experiments;
  const small = manifest.filter(entry =>
    entry.path.startsWith('physics-middle/') && entry.number && Number(entry.number.split('-')[0]) < 10);
  assert.equal(small.length, 9);
  for (const entry of small) {
    const original = entry.path.match(/实验(\d+)/)[1];
    assert.equal(entry.number, original.padStart(2, '0'));
    assert.equal(CatalogControl.matchesSearch(entry, original), true);
    assert.equal(CatalogControl.matchesSearch(entry, entry.number), true);
  }
  for (let original = 1; original <= 9; original++) {
    const formatted = String(original).padStart(2, '0');
    const matches = published.filter(entry => CatalogControl.matchesSearch(entry, formatted));
    assert.deepEqual(matches.map(entry => entry.path), [`physics-middle/初中物理实验${original}.html`]);
  }
});

test('高中物理清单与公开卡片包含九十一个实验页面，暂存库不进入目录', () => {
  const control = JSON.parse(fs.readFileSync(path.join(root, 'catalog-control.json'), 'utf8'));
  const high = manifest.filter(entry => entry.path.startsWith('physics-high/'));
  assert.equal(high.length, 91);
  const rules = Object.keys(control.experiments).filter(path => path.startsWith('physics-high/'));
  assert.deepEqual(high.map(entry => entry.path).sort(), rules.sort());
  const published = CatalogControl.apply(manifest, control).experiments;
  const cards = CatalogControl.catalogGroups(manifest, published, control)['物理 · 高中'];
  assert.deepEqual(cards.map(index => published[index].path), high.map(entry => entry.path));
  assert.ok(manifest.every(entry => !entry.path.startsWith('暂存库/')));
});

test('高中目录按知识主题归类，保留每项的导航索引和主题检索', () => {
  const expected = [
    ['运动学', ['探究小车速度随时间变化的规律', '探究平抛运动的特点', '探究自由落体运动的规律', '测量做直线运动物体的瞬时速度', '测量自由落体加速度', '观察做曲线运动物体的速度方向', '探究物体做曲线运动的条件', '探究运动的合成与分解', '用频闪照相探究平抛运动的特点']],
    ['力与运动', ['伽利略的理想斜面实验', '探究两个互成角度的力的合成规律', '探究加速度与力、质量的关系', '探究向心力大小与半径、角速度、质量的关系', '探究弹簧弹力与形变量的关系', '验证动量守恒定律', '探究牛顿第三定律', '研究超重和失重现象', '探究碰撞中的不变量', '探究弹性碰撞和非弹性碰撞的特点', '用平抛法验证动量守恒定律']],
    ['机械能', ['验证机械能守恒定律', '用光电门验证机械能守恒定律']],
    ['机械振动与波', ['用单摆测量重力加速度', '探究单摆周期与摆长之间的关系', '观察弹簧振子的运动', '描绘简谐运动的图像', '研究受迫振动的频率', '观察共振现象', '观察波的产生和传播', '观察波的特征', '观察波的干涉现象', '观察波的衍射现象', '体验多普勒效应', '用单摆图像法测量重力加速度', '用杆线摆探究周期与等效重力加速度的关系']],
    ['静电场与电容', ['库仑扭秤实验', '观察电容器的充放电现象', '观察静电感应现象', '模拟常见电场的电场线分布', '描绘静电场中的等势线', '观察带电粒子在电场中的运动', '用电流传感器测量电容器的放电电荷量']],
    ['电路与电学测量', ['使用多用电表测量电压和电流', '使用多用电表测量电阻', '探究导体电阻与长度、横截面积及材料的关系', '测量电池的电动势和内阻', '测量金属丝的电阻率', '利用多用电表检测和排除电路故障', '验证闭合电路欧姆定律', '用累积法测量金属丝的电阻率', '用电阻箱测水果电池的电动势和内阻']],
    ['电磁感应', ['探究变压器原副线圈电压与匝数的关系', '探究感应电流的方向', '探究产生感应电流的条件', '探究楞次定律', '探究法拉第电磁感应定律', '观察通电和断电自感现象', '观察涡流、电磁阻尼与电磁驱动现象', '观察交变电流的特点', '观察电磁振荡电路中电流的波形', '电磁波的发射与接收', '观察赫兹实验']],
    ['光学', ['测量玻璃的折射率', '用双缝干涉测量光的波长', '观察光的全反射现象', '探究光的折射定律', '观察光的干涉现象', '观察光的衍射现象', '观察光的偏振现象', '观察激光的特性', '用劈尖干涉研究空气薄膜厚度', '用全反射法测量水的折射率']],
    ['热学', ['探究气体等温变化的规律', '用油膜法估测油酸分子的大小', '探究气体的等压变化和等容变化规律', '观察布朗运动', '观察晶体的各向异性和非晶体的各向同性', '观察液体的表面张力', '观察毛细现象', '用燃气表比较不同火力的烧水效率']],
    ['测量与实验基本操作', ['长度的测量及其测量工具的选用']],
    ['传感器与自动控制', ['利用传感器制作简单的自动控制装置', '观察常见传感器的工作原理', '探究薄膜压力传感器的电阻与压力关系']],
    ['磁场与磁力', ['观察通电导线周围的磁场分布', '探究安培力的方向与电流方向和磁场方向的关系', '观察电子束在磁场中的偏转', '观察带电粒子在磁场中的运动径迹']],
    ['近代物理', ['观察阴极射线及原子光谱', '模拟α粒子散射实验', '观察光电效应现象']],
  ];
  const control = JSON.parse(fs.readFileSync(path.join(root, 'catalog-control.json'), 'utf8'));
  const published = CatalogControl.apply(manifest, control).experiments;
  const indexes = CatalogControl.catalogGroups(manifest, published, control)['物理 · 高中'];
  const sections = CatalogControl.topicSections(published, indexes);
  assert.deepEqual(sections.map(section => section.title), expected.map(([topic]) => topic));
  for (const [order, section] of sections.entries()) {
    const [topic, titles] = expected[order];
    const items = section.indexes.map(index => published[index]);
    assert.deepEqual(items.map(entry => entry.path).sort(), titles.map(title => `physics-high/${title}.html`).sort());
    items.forEach((entry, index) => {
      assert.equal(entry.topicOrder, order);
      assert.equal(CatalogControl.initialIndex(manifest, published, entry.path, 0), section.indexes[index]);
      assert.equal(CatalogControl.matchesSearch(entry, topic), true);
    });
  }
  const matches = indexes.map(index => published[index]).filter(entry => CatalogControl.matchesSearch(entry, '量具 伏安法'));
  assert.deepEqual(matches.map(entry => entry.title), ['测量金属丝的电阻率']);
  for (const [query, title] of [
    ['插针 折射定律', '测量玻璃的折射率'],
    ['测量头 条纹间距', '用双缝干涉测量光的波长'],
    ['绝对压强 气柱', '探究气体等温变化的规律'],
    ['单分子油膜 方格法', '用油膜法估测油酸分子的大小'],
    ['匝数 互感', '探究变压器原副线圈电压与匝数的关系'],
    ['检流计 楞次定律', '探究感应电流的方向'],
    ['纸带 对称区间', '测量做直线运动物体的瞬时速度'],
    ['游标卡尺 内径', '长度的测量及其测量工具的选用'],
    ['光控开关 继电器', '利用传感器制作简单的自动控制装置'],
    ['作用力与反作用力 双测力计', '探究牛顿第三定律'],
    ['临界角 半圆玻璃', '观察光的全反射现象'],
    ['测量匀变速直线运动物体的加速度', '探究小车速度随时间变化的规律'],
    ['灯座 电路故障', '利用多用电表检测、排除电路故障'],
    ['正弦比 半圆玻璃', '探究光的折射定律'],
  ]) {
    const found = indexes.map(index => published[index]).filter(entry => CatalogControl.matchesSearch(entry, query));
    assert.deepEqual(found.map(entry => entry.title), [title]);
  }
});

test('货船故事检索实际低频声主题，不误归到浮力或淡水', () => {
  const lesson = manifest.find(entry => entry.path === 'physics-popular-science/货船神秘失踪交互版.html');
  assert.equal(CatalogControl.matchesSearch(lesson, '次声波'), true);
  assert.equal(CatalogControl.matchesSearch(lesson, '低频 共振'), true);
  assert.equal(CatalogControl.matchesSearch(lesson, '浮力'), false);
  assert.equal(CatalogControl.matchesSearch(lesson, '淡水'), false);
});

test('相近主题的关键词区分实际器材、方法和观察证据', () => {
  const lesson = path => manifest.find(entry => entry.path === path);
  const absent = [
    ['physics-popular-science/声的频谱有声交互版.html', '音叉'],
    ['physics-popular-science/三原色光交互版-模板.html', '遮光片'],
    ['physics-popular-science/千里江陵一日还-单程修正版.html', '逆流'],
    ['physics-popular-science/双缝干涉观测与否交互版.html', '粒子采样'],
  ];
  for (const [path, word] of absent) assert.equal(CatalogControl.matchesSearch(lesson(path), word), false, path+' 不提供 '+word);
  assert.equal(CatalogControl.matchesSearch(lesson('physics-middle/初中物理实验35.html'), '音叉'), true);
  assert.equal(CatalogControl.matchesSearch(lesson('physics-middle/初中物理实验43.html'), '遮光片'), true);
  assert.equal(CatalogControl.matchesSearch(lesson('physics-middle/初中物理实验39.html'), '光具座'), true);
  assert.equal(CatalogControl.matchesSearch(lesson('physics-popular-science/千里江陵一日还.html'), '逆流'), true);
  assert.equal(CatalogControl.matchesSearch(lesson('physics-popular-science/波粒二象性交互版.html'), '粒子采样'), true);
});

test('历史记录名称使用当前清单，已隐藏实验也不展示旧开发备注', () => {
  assert.equal(typeof CatalogControl.historyTitle, 'function');
  const source = [item('现在名称')];
  const old = { path:source[0].path, title:'旧名称（最终版）' };
  assert.equal(CatalogControl.historyTitle(old, source), '现在名称');
  assert.equal(CatalogControl.historyTitle({ path:'removed.html', title:'此前实验' }, source), '此前实验');
  const start = html.indexOf('function renderHist(){');
  const end = html.indexOf("document.getElementById('histList').addEventListener", start);
  const element = { innerHTML:'' };
  const context = vm.createContext({ document:{ getElementById:()=>element }, loadHist:()=>[old], MANIFEST:[], SOURCE_MANIFEST:source, CatalogControl,
    PUBLISHING_STATES:{ [old.path]:'hidden' }, Date, esc:value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;') });
  vm.runInContext(html.slice(start, end)+'\nrenderHist();', context);
  assert.match(element.innerHTML, /现在名称/);
  assert.doesNotMatch(element.innerHTML, /最终版/);
  assert.match(element.innerHTML, /已从目录隐藏/);
});

test('真实目录渲染将别名高亮至代表，分类搜索仍使用原导航索引', () => {
  const source = [item('形变', { topic:'运动与力', topicOrder:1, number:'19' }),
    item('反射', { topic:'光现象', topicOrder:3, number:'36', keywords:['反射角'] }),
    item('反射旧入口', { topic:'光现象', topicOrder:3, catalogAliasOf:'physics-middle/反射.html' })];
  const nodes = new Map();
  const node = id => { if(!nodes.has(id)) nodes.set(id, { innerHTML:'', handlers:{}, addEventListener(kind,fn){ this.handlers[kind]=fn; } });return nodes.get(id); };
  const context = vm.createContext({ document:{ getElementById:node, querySelectorAll:()=>[] }, MANIFEST:source, CatalogControl, cur:2, goTo:()=>{}, closePanels:()=>{},
    esc:value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;') });
  const start = html.indexOf('/* ---------- catalog ---------- */');
  const end = html.indexOf('/* ---------- panels ---------- */', start);
  vm.runInContext(html.slice(start,end)+'\nrenderChips();renderCat();', context);
  assert.match(node('catList').innerHTML, /运动与力/);
  assert.match(node('catList').innerHTML, /光现象/);
  assert.match(node('catList').innerHTML, /class="cat-item cur" data-i="1"/);
  assert.doesNotMatch(node('catList').innerHTML, /反射旧入口/);
  assert.match(node('catList').innerHTML, /class="no">36</);
  node('catInput').handlers.input({ target:{ value:'反射角' } });
  assert.match(node('catList').innerHTML, /data-i="1"/);
  assert.doesNotMatch(node('catList').innerHTML, /形变/);
});

test('各层目录独立折叠，搜索临时展开且清空后恢复', () => {
  const source = [item('反射', { topic:'光现象', topicOrder:3 }), item('摩擦', { topic:'运动与力', topicOrder:1 })];
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { innerHTML:'', handlers:{}, addEventListener(kind,fn){ this.handlers[kind]=fn; } });
    return nodes.get(id);
  };
  const context = vm.createContext({ document:{ getElementById:node, querySelectorAll:()=>[] }, MANIFEST:source, CatalogControl, cur:0,
    goTo:()=>assert.fail('折叠不能切换实验'), closePanels:()=>assert.fail('折叠不能关闭目录'),
    esc:value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;') });
  const start = html.indexOf('/* ---------- catalog ---------- */');
  const end = html.indexOf('/* ---------- panels ---------- */', start);
  vm.runInContext(html.slice(start,end)+'\nrenderCat();', context);
  const details = () => [...node('catList').innerHTML.matchAll(/<details[^>]*data-cat-key="([^"]+)"([^>]*)>/g)];
  assert.equal(details().length, 3, '学段与两个知识分组均可折叠');
  assert.ok(details().every(match=>/\bopen\b/.test(match[2])), '默认全部展开');
  const keys = details().map(match=>match[1]);
  const toggle = key => {
    let prevented = false;
    const section = { dataset:{ catKey:key }, open:true };
    node('catList').handlers.click({ target:{ closest:selector=>selector==='summary'?{ parentElement:section }:null }, preventDefault(){ prevented=true; } });
    assert.equal(prevented, true);
    assert.equal(section.open, false);
  };
  toggle(keys[1]);
  vm.runInContext('renderCat();', context);
  assert.deepEqual(details().map(match=>/\bopen\b/.test(match[2])), [true,false,true]);
  toggle(keys[0]);
  node('catInput').handlers.input({ target:{ value:'摩擦' } });
  assert.ok(details().every(match=>/\bopen\b/.test(match[2])), '搜索展开匹配实验的所有父分组');
  toggle(keys[1]);
  node('catInput').handlers.input({ target:{ value:'' } });
  assert.deepEqual(details().map(match=>/\bopen\b/.test(match[2])), [false,false,true], '搜索期间的折叠不改动原状态');
  assert.match(node('catList').innerHTML, /class="cat-count"[^>]*>2</);
});
