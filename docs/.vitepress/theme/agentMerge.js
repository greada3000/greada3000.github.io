// Each former course occupied four consecutive pages. Keep these offsets stable.
export const agentUnits = [
  ['transformer-lab', 1], ['lora-lab', 5], ['graphrag-lab', 9],
  ['multimodal-agent', 13], ['agent-frameworks', 17], ['agent-permissions', 21],
  ['agent-sandbox', 25], ['ai-gateway', 29], ['agent-ops', 33],
].map(([slug, start]) => ({
  slug, start, filename: slug === 'agent-frameworks' ? 'Agent框架实战四讲.md' : slug + '.md',
}))

export function agentLink(page) {
  return '/study/agent-lab/' + (page === 1 ? '' : page + '.html')
}
