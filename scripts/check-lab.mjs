import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { all, groups, search } from '../docs/.vitepress/theme/catalog.js'
assert.equal(new Set(all.map(d=>d.id)).size,all.length)
assert.deepEqual(new Set(all.map(d=>d.group)),new Set(groups))
for(const d of all)assert.ok(search(d.name).some(hit=>hit.d===d))
for(const [q,id,i] of [['epoll','mux',2],['REQUIRES_NEW','tx',1],['缓存雪崩','cache',4],['幻读','isolation',4]]){
  assert.ok(search(q).some(hit=>hit.d.id===id && hit.i===i),q)
}
const annotated=new Set('gc cycle mvcc isolation cache ioc aop boot tx memory stack new age g1 delegation aqs cas io mux reactor copy http2'.split(' '))
for(const id of annotated)assert.ok(all.some(d=>d.id===id),id)
let runs=0
for (const d of all) {
  assert.ok(existsSync(new URL('../docs/study/'+d.book+'/index.md',import.meta.url)),d.book)
  const params=d.inputs.reduce((rows,p)=>rows.flatMap(v=>Array.from(
    {length:p.max-p.min+1},(_,i)=>({...v,[p.key]:p.min+i})
  )),[{}])
  for(const values of params) for(let i=0;i<Math.max(1,d.choices.length);i++){
    if(values.core>values.max)continue
    const frames=d.run(values,i)
    assert.ok(frames.length>1 && frames.every(f=>f.title&&f.detail&&(f.rows.length||f.plot)),d.id)
    const {rows,plot}=frames.at(-1)
    if(annotated.has(d.id))assert.ok(frames.every(f=>f.why?.length>5),d.id)
    const get=label=>rows.find(r=>r.label===label).values.map(v=>String(v).replace(/^\*/, ''))
    switch(d.id){
      case 'tx': assert.deepEqual(get('订单'),[i?'已提交':'已撤销']);break
      case 'cas': assert.deepEqual(get('共享值'),[String(values.initial+(i?1:2))]);break
      case 'mvcc': assert.equal(Number(frames.at(-2).rows[2].values[0].toString().replace('*','')),i?values.balance:100);break
      case 'stack': assert.deepEqual(get('操作数'),[String(values.depth*(values.depth+1)/2)]);break
      case 'g1': for(const f of frames)assert.equal(f.plot.regions.filter(r=>r==='空').length,Number(String(f.rows[1].values[0]).replace('*','')));break
      case 'cache': assert.equal(plot.n,[values.count,0,values.count,1,values.count,Math.ceil(values.count/4)][i]);break
      case 'mux': assert.equal(get('用户态检查').length,i===2?1:values.count);break
    }
    if(d.id==='pool'){
      assert.equal(rows[2].values.length,Math.max(0,values.count-values.max-values.queue))
      assert.equal(rows[3].values.length+rows[2].values.length,values.count)
      assert.equal(rows[1].values.length,0)
    }
    if(d.id==='gc')assert.equal(rows[2].values.length,i?values.count-1:0)
    if(d.id==='sort')assert.deepEqual(plot.arr,frames[0].plot.arr.slice().sort((a,b)=>a-b))
    if(d.id==='tree' && i===1)assert.deepEqual(rows[0].values,[10,20,30,40,50,60,70])
    if(d.id==='bplus' && !i){
      const keys=rows[1].values.flatMap(s=>s.match(/\d+/g).map(Number))
      assert.deepEqual(keys,[...new Set([10,20,30,40,50,60,70,80,90,values.key])].sort((a,b)=>a-b))
      assert.equal(rows[0].values.length,rows[1].values.length-1)
    }
    if(d.id==='ring')assert.equal(rows.flatMap(row=>row.values).length,values.keys)
    runs++
  }
}
console.log('通过 '+all.length+' 个演示、'+runs+' 组参数与场景检查。')
