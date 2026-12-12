import { lessons } from './scenarios.js'
import { structures } from './structures.js'
import { jvmLab } from './jvmLab.js'
import { dataLab } from './dataLab.js'
import { ioLab } from './ioLab.js'
import { springLab } from './springLab.js'

export const all=[...lessons,...structures,...jvmLab,...dataLab,...ioLab,...springLab]
export const groups=['Java','JVM','Spring','MySQL','Redis','I/O','网络','数据结构','算法','运行时']
export const references={
  isolation:'https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html',
  mvcc:'https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html',
  tx:'https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html',
  boot:'https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html',
  g1:'https://docs.oracle.com/en/java/javase/26/gctuning/garbage-first-g1-garbage-collector1.html',
  http2:'https://www.rfc-editor.org/rfc/rfc9113.html',
  mux:'https://man7.org/linux/man-pages/man7/epoll.7.html'
}
const normalize=s=>s.toLowerCase().replace(/[\s/、·]/g,'')
export function search(query){
  const q=normalize(query)
  return all.flatMap(d=>{
    const i=d.choices.findIndex(c=>normalize(c).includes(q))
    const match=[d.group,d.name,d.group+d.name].some(v=>normalize(v).includes(q))
    if(!match&&i<0&&!normalize(d.tip).includes(q))return []
    return [{d,i:Math.max(0,i),label:d.name+(i>=0&&normalize(d.name)!==q?' · '+d.choices[i]:'')}]
  })
}
