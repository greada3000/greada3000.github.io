// Preserve former study URLs and the first heading of each old segment.
export const movedNotes = [
  {"slug":"advanced-guide","filename":"后端与Agent进阶学习路线.md","name":"项目学习路线","anchors":[""]},
  {"slug":"networking-http","filename":"01-计算机网络与HTTP.md","name":"网络与 HTTP","anchors":["","#6-安全方法幂等与缓存","#11-练习与验收"]},
  {"slug":"os-linux","filename":"02-操作系统与Linux.md","name":"操作系统与 Linux","anchors":["","#6-管道重定向与日志","#11-参考资料"]},
  {"slug":"testing-cicd","filename":"03-自动化测试与CICD.md","name":"测试与 CI/CD","anchors":["","#3-测试如何组织","#8-练习与验收"]},
  {"slug":"nginx-https","filename":"04-Nginx与HTTPS.md","name":"Nginx 与 HTTPS","anchors":["","#5-https-配置的组成","#10-面试与练习"]},
  {"slug":"observability-performance","filename":"05-可观测性与性能分析.md","name":"可观测性与性能分析","anchors":["","#4-trace-中的-span-与上下文","#8-告警应对应用户影响"]},
  {"slug":"system-design-distributed","filename":"06-软件设计与分布式系统基础.md","name":"分布式系统基础","anchors":["","#6-分布式系统最难的是部分失败","#11-项目练习面试与验收"]},
  {"slug":"python-agent","filename":"07-Python与Agent后端.md","name":"Python 与 Agent 后端","anchors":["","#3-asyncio并发不是把函数改成-async","#5-从内存转向-postgresql"]},
  {"slug":"frontend-vue","filename":"08-前端基础与Vue.md","name":"前端基础与 Vue","anchors":["","#4-typescript-类型只覆盖静态检查","#7-接入真实后端需要补什么"]},
  {"slug":"algorithms-interview","filename":"09-数据结构算法与面试贯通.md","name":"数据结构与算法","anchors":["","#6-top-k只保留必要候选","#9-算法思维如何联系工程"]}
]
export const notesBySlug = new Map(movedNotes.map(note => [note.slug, note]))
export function resourceLink(slug) {
  return notesBySlug.has(slug) ? '/notes/' + slug + '.html' : '/study/' + slug + '/'
}
