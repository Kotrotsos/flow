// Diagram templates in Schematic Studio format.
// Blocks: { id, variant: block|hub|text|icon, x, y, w, h, icon, color, title, desc }
// Conns:  { id, from:{block,side,port}, to:{block,side,port}, route: tight|racetrack|straight,
//           radius, arrow: none|end|both, color, width, dash: dashed|solid, waypoints?, midT? }
// Sides: top|right|bottom|left. Ports 0..2 sit at 1/4, 1/2, 3/4 of the side.
// Palette + icon set match the Schematic Studio editor.

const C = {
  blue: '#4f97df',
  green: '#3fb950',
  yellow: '#e3b341',
  coral: '#db6d5a',
  magenta: '#d08bf0',
  cyan: '#5fd0d8',
  gray: '#8b93a1',
}

function blk(id, x, y, icon, color, title, desc, extra = {}) {
  return { id, variant: 'block', x, y, w: 190, h: 62, icon, color, title, desc, ...extra }
}
function hub(id, x, y, icon, color, title, desc, w = 300) {
  return { id, variant: 'hub', x, y, w, h: 52, icon, color, title, desc }
}
function txt(id, x, y, title, color = C.gray, w = 180) {
  // bg 'canvas' masks connector lines running underneath the label
  return { id, variant: 'text', x, y, w, h: 30, icon: '', color, bg: 'canvas', title, desc: '' }
}
function conn(id, from, to, opts = {}) {
  const [fb, fs, fp] = from
  const [tb, ts, tp] = to
  const c = {
    id,
    from: { block: fb, side: fs, port: fp },
    to: { block: tb, side: ts, port: tp },
    route: opts.route || 'tight',
    radius: opts.radius == null ? 12 : opts.radius,
    arrow: opts.arrow || 'end',
    color: opts.color || C.gray,
    width: opts.width || 2,
    dash: opts.dash || 'dashed',
  }
  if (opts.waypoints) c.waypoints = opts.waypoints
  if (opts.midT != null) c.midT = opts.midT
  return c
}

export const templates = [
  {
    key: 'agent-loop',
    name: 'Agent loop',
    category: 'Agent patterns',
    description:
      'The core agentic loop: the model reads its context, decides on a tool call, the tool runs, and the observation is appended back into context — repeat until done.',
    blocks: [
      blk('model', 150, 170, 'cpu', C.coral, 'MODEL', 'reads context, decides'),
      blk('call', 430, 170, 'wrench', C.gray, 'TOOL CALL', 'picks a tool + inputs'),
      blk('runs', 710, 170, 'square-terminal', C.gray, 'TOOL RUNS', 'executes for real'),
      blk('obs', 990, 170, 'corner-down-left', C.gray, 'OBSERVATION', 'result appended'),
      hub('hub', 520, 360, 'pin', C.coral, 'ALWAYS IN CONTEXT', 'system prompt · tools · history'),
    ],
    conns: [
      conn('c1', ['model', 'right', 0], ['call', 'left', 0], { color: C.coral }),
      conn('c2', ['call', 'right', 0], ['runs', 'left', 0]),
      conn('c3', ['runs', 'right', 0], ['obs', 'left', 0]),
      conn('c4', ['obs', 'bottom', 1], ['model', 'bottom', 0], { route: 'racetrack', color: C.coral }),
    ],
  },

  {
    key: 'mcp',
    name: 'How MCP works',
    category: 'Core concepts',
    description:
      'Model Context Protocol: a host app runs one MCP client per server, speaking JSON-RPC 2.0 over stdio or streamable HTTP. Servers expose tools, resources and prompts that wrap external systems.',
    blocks: [
      blk('llm', 150, 70, 'cpu', C.coral, 'LLM (CLAUDE)', 'decides when to call tools'),
      blk('host', 150, 280, 'message-square', C.gray, 'HOST APP', 'Claude Desktop, Code, IDE'),
      blk('client', 430, 280, 'box', C.blue, 'MCP CLIENT', 'one per server, in the host'),
      blk('server', 730, 280, 'server', C.blue, 'MCP SERVER', 'declares capabilities'),
      blk('tools', 1020, 120, 'wrench', C.green, 'TOOLS', 'model-controlled actions'),
      blk('resources', 1020, 280, 'database', C.cyan, 'RESOURCES', 'app-controlled context'),
      blk('prompts', 1020, 440, 'file-text', C.magenta, 'PROMPTS', 'user-invoked templates'),
      blk('external', 730, 480, 'globe', C.gray, 'EXTERNAL SYSTEMS', 'files, DBs, APIs, SaaS'),
      txt('proto', 470, 226, 'json-rpc 2.0 · stdio / http', C.blue, 220),
    ],
    conns: [
      conn('c1', ['llm', 'bottom', 1], ['host', 'top', 1], { color: C.coral, arrow: 'both' }),
      conn('c2', ['host', 'right', 1], ['client', 'left', 1]),
      conn('c3', ['client', 'right', 1], ['server', 'left', 1], { color: C.blue }),
      conn('c4', ['server', 'right', 0], ['tools', 'left', 1], { color: C.green }),
      conn('c5', ['server', 'right', 1], ['resources', 'left', 1], { color: C.cyan }),
      conn('c6', ['server', 'right', 2], ['prompts', 'left', 1], { color: C.magenta }),
      conn('c7', ['server', 'bottom', 1], ['external', 'top', 1]),
    ],
  },

  {
    key: 'skills',
    name: 'How skills work',
    category: 'Core concepts',
    description:
      'Agent Skills use progressive disclosure: only name + description are preloaded; the full SKILL.md is read when the request matches, and bundled files or scripts load only as needed.',
    blocks: [
      hub('meta', 380, 30, 'pin', C.cyan, 'SKILL METADATA', 'name + description, preloaded'),
      blk('request', 150, 180, 'message-square', C.gray, 'REQUEST', 'user asks for something'),
      blk('claude', 430, 180, 'cpu', C.coral, 'CLAUDE', 'matches skill descriptions'),
      blk('skillmd', 710, 180, 'file-text', C.blue, 'READ SKILL.MD', 'full instructions on match'),
      blk('bundle', 710, 380, 'folder', C.green, 'FILES & SCRIPTS', 'read / executed as needed'),
      blk('work', 990, 180, 'zap', C.blue, 'EXECUTE TASK', 'follows the instructions'),
      blk('response', 1270, 180, 'check', C.magenta, 'RESPONSE', ''),
      txt('l1', 700, 96, 'level 1 · metadata only', C.cyan, 190),
      txt('l2', 740, 140, 'level 2 · on match', C.blue, 160),
      txt('l3', 750, 320, 'level 3 · on demand', C.green, 170),
    ],
    conns: [
      conn('c1', ['meta', 'bottom', 1], ['claude', 'top', 1], { color: C.cyan }),
      conn('c2', ['request', 'right', 1], ['claude', 'left', 1]),
      conn('c3', ['claude', 'right', 1], ['skillmd', 'left', 1], { color: C.coral }),
      conn('c4', ['skillmd', 'bottom', 1], ['bundle', 'top', 1], { color: C.green }),
      conn('c5', ['skillmd', 'right', 1], ['work', 'left', 1], { color: C.blue }),
      conn('c6', ['bundle', 'right', 1], ['work', 'bottom', 1], { color: C.green }),
      conn('c7', ['work', 'right', 1], ['response', 'left', 1]),
    ],
  },

  {
    key: 'llm-inference',
    name: 'How an LLM works',
    category: 'Core concepts',
    description:
      'Autoregressive inference: text is tokenized and embedded, the transformer stack scores the vocabulary, one token is sampled, appended, and the loop repeats until a stop token.',
    blocks: [
      blk('input', 150, 130, 'arrow-right', C.gray, 'INPUT TEXT', 'the prompt'),
      blk('tokenizer', 430, 130, 'code', C.blue, 'TOKENIZER', 'text → token IDs'),
      blk('embed', 710, 130, 'layers', C.blue, 'EMBEDDINGS', 'IDs → vectors'),
      blk('transformer', 990, 130, 'cpu', C.coral, 'TRANSFORMER ×N', 'attention + MLP layers'),
      blk('sample', 990, 330, 'git-branch', C.yellow, 'SAMPLING', 'softmax · temperature · top-p'),
      blk('next', 710, 330, 'zap', C.green, 'NEXT TOKEN', 'appended to sequence'),
      blk('output', 430, 330, 'check', C.magenta, 'OUTPUT TEXT', 'detokenized at stop token'),
      txt('loop', 640, 258, 'append & repeat', C.coral, 140),
      txt('stop', 620, 366, 'until stop', C.magenta, 100),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['tokenizer', 'left', 1]),
      conn('c2', ['tokenizer', 'right', 1], ['embed', 'left', 1], { color: C.blue }),
      conn('c3', ['embed', 'right', 1], ['transformer', 'left', 1], { color: C.blue }),
      conn('c4', ['transformer', 'bottom', 1], ['sample', 'top', 1], { color: C.coral }),
      conn('c5', ['sample', 'left', 1], ['next', 'right', 1], { color: C.yellow }),
      conn('c6', ['next', 'top', 0], ['embed', 'bottom', 1], { route: 'racetrack', color: C.coral }),
      conn('c7', ['next', 'left', 2], ['output', 'right', 2], { color: C.magenta }),
    ],
  },

  {
    key: 'rag',
    name: 'RAG',
    category: 'Core concepts',
    description:
      'Retrieval-augmented generation: documents are chunked, embedded and indexed offline; at query time the question is embedded, similar chunks retrieved and assembled into the prompt for a grounded answer.',
    blocks: [
      txt('lane1', 150, 50, 'ingestion · offline', C.gray, 170),
      blk('docs', 150, 110, 'folder', C.gray, 'DOCUMENTS', 'PDFs, wikis, tickets, code'),
      blk('chunk', 430, 110, 'layers', C.blue, 'CHUNKING', 'split into passages'),
      blk('embA', 710, 110, 'cpu', C.coral, 'EMBEDDING MODEL', 'chunks → vectors'),
      blk('store', 990, 110, 'database', C.cyan, 'VECTOR STORE', 'indexed vectors + text'),
      txt('lane2', 150, 290, 'query · at runtime', C.gray, 170),
      blk('query', 150, 350, 'message-square', C.gray, 'USER QUERY', ''),
      blk('embB', 430, 350, 'cpu', C.coral, 'EMBEDDING MODEL', 'same model as ingestion'),
      blk('search', 710, 350, 'box', C.blue, 'SIMILARITY SEARCH', 'k-NN in vector space'),
      blk('topk', 990, 350, 'database', C.cyan, 'TOP-K CHUNKS', 'most relevant passages'),
      blk('assemble', 1270, 350, 'file-text', C.blue, 'PROMPT ASSEMBLY', 'query + retrieved context'),
      blk('llm', 1270, 110, 'cpu', C.coral, 'LLM', 'generates grounded answer'),
      txt('knn', 830, 250, 'k-NN lookup', C.cyan, 110),
    ],
    conns: [
      conn('c1', ['docs', 'right', 1], ['chunk', 'left', 1]),
      conn('c2', ['chunk', 'right', 1], ['embA', 'left', 1], { color: C.blue }),
      conn('c3', ['embA', 'right', 1], ['store', 'left', 1], { color: C.coral }),
      conn('c4', ['query', 'right', 1], ['embB', 'left', 1]),
      conn('c5', ['embB', 'right', 1], ['search', 'left', 1], { color: C.coral }),
      conn('c6', ['store', 'bottom', 1], ['search', 'top', 1], { color: C.cyan }),
      conn('c7', ['search', 'right', 1], ['topk', 'left', 1], { color: C.blue }),
      conn('c8', ['topk', 'right', 1], ['assemble', 'left', 1], { color: C.cyan }),
      conn('c9', ['assemble', 'top', 1], ['llm', 'bottom', 1], { color: C.coral }),
    ],
  },

  {
    key: 'react-loop',
    name: 'ReAct loop',
    category: 'Agent patterns',
    description:
      'Reason + Act: the model interleaves explicit reasoning (thought), tool use (action) and environment feedback (observation) until the task is solved.',
    blocks: [
      blk('task', 150, 170, 'message-square', C.gray, 'TASK', 'goal given to the agent'),
      blk('thought', 430, 170, 'brain', C.coral, 'THOUGHT', 'reason, plan next step'),
      blk('action', 710, 170, 'wrench', C.green, 'ACTION', 'use a tool'),
      blk('obs', 710, 370, 'corner-down-left', C.cyan, 'OBSERVATION', 'environment result'),
      blk('gate', 430, 370, 'git-branch', C.yellow, 'SOLVED?', 'check progress'),
      blk('answer', 150, 370, 'check', C.magenta, 'FINAL ANSWER', ''),
      txt('no', 470, 290, 'no · iterate', C.coral, 100),
      txt('yes', 350, 406, 'yes', C.magenta, 50),
    ],
    conns: [
      conn('c1', ['task', 'right', 1], ['thought', 'left', 1]),
      conn('c2', ['thought', 'right', 1], ['action', 'left', 1], { color: C.coral }),
      conn('c3', ['action', 'bottom', 1], ['obs', 'top', 1], { color: C.green }),
      conn('c4', ['obs', 'left', 1], ['gate', 'right', 1], { color: C.cyan }),
      conn('c5', ['gate', 'top', 1], ['thought', 'bottom', 1], { color: C.coral }),
      conn('c6', ['gate', 'left', 2], ['answer', 'right', 2], { color: C.magenta }),
    ],
  },

  {
    key: 'prompt-chaining',
    name: 'Prompt chaining',
    category: 'Workflow patterns',
    description:
      'Decompose a task into fixed sequential LLM calls, with a programmatic gate between steps that validates intermediate output before continuing.',
    blocks: [
      blk('input', 150, 170, 'arrow-right', C.gray, 'INPUT', ''),
      blk('llm1', 430, 170, 'cpu', C.coral, 'LLM CALL 1', 'draft an outline'),
      blk('gate', 710, 170, 'git-branch', C.yellow, 'GATE', 'programmatic check'),
      blk('llm2', 990, 170, 'cpu', C.coral, 'LLM CALL 2', 'expand to a draft'),
      blk('llm3', 1270, 170, 'cpu', C.coral, 'LLM CALL 3', 'polish + format'),
      blk('output', 1550, 170, 'check', C.magenta, 'OUTPUT', ''),
      blk('fail', 710, 370, 'corner-down-left', C.gray, 'EXIT', 'gate rejected the output'),
      txt('pass', 920, 140, 'pass', C.green, 50),
      txt('failtxt', 830, 290, 'fail', C.coral, 50),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['llm1', 'left', 1]),
      conn('c2', ['llm1', 'right', 1], ['gate', 'left', 1], { color: C.coral }),
      conn('c3', ['gate', 'right', 1], ['llm2', 'left', 1], { color: C.green }),
      conn('c4', ['llm2', 'right', 1], ['llm3', 'left', 1], { color: C.coral }),
      conn('c5', ['llm3', 'right', 1], ['output', 'left', 1], { color: C.coral }),
      conn('c6', ['gate', 'bottom', 1], ['fail', 'top', 1], { color: C.coral }),
    ],
  },

  {
    key: 'routing',
    name: 'Routing',
    category: 'Workflow patterns',
    description:
      'A router LLM classifies the input and dispatches it to a specialized downstream prompt, model or toolset per category.',
    blocks: [
      blk('input', 150, 270, 'arrow-right', C.gray, 'INPUT', ''),
      blk('router', 430, 270, 'cpu', C.coral, 'ROUTER LLM', 'classifies the request'),
      blk('h1', 770, 90, 'cpu', C.blue, 'SPECIALIST A', 'general questions'),
      blk('h2', 770, 270, 'cpu', C.blue, 'SPECIALIST B', 'refund requests'),
      blk('h3', 770, 450, 'cpu', C.blue, 'SPECIALIST C', 'technical support'),
      blk('output', 1110, 270, 'check', C.magenta, 'OUTPUT', ''),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['router', 'left', 1]),
      conn('c2', ['router', 'right', 0], ['h1', 'left', 1], { color: C.coral }),
      conn('c3', ['router', 'right', 1], ['h2', 'left', 1], { color: C.coral }),
      conn('c4', ['router', 'right', 2], ['h3', 'left', 1], { color: C.coral }),
      conn('c5', ['h1', 'right', 1], ['output', 'left', 0], { color: C.blue }),
      conn('c6', ['h2', 'right', 1], ['output', 'left', 1], { color: C.blue }),
      conn('c7', ['h3', 'right', 1], ['output', 'left', 2], { color: C.blue }),
    ],
  },

  {
    key: 'parallelization',
    name: 'Parallelization',
    category: 'Workflow patterns',
    description:
      'Run LLM calls in parallel and aggregate: sectioning splits a task into independent subtasks; voting runs the same task multiple times for diverse or majority answers.',
    blocks: [
      blk('input', 150, 270, 'arrow-right', C.gray, 'INPUT', ''),
      blk('split', 430, 270, 'layers', C.blue, 'SPLIT', 'sections · or same task ×N'),
      blk('l1', 770, 90, 'cpu', C.coral, 'LLM CALL 1', ''),
      blk('l2', 770, 270, 'cpu', C.coral, 'LLM CALL 2', ''),
      blk('l3', 770, 450, 'cpu', C.coral, 'LLM CALL 3', ''),
      blk('agg', 1110, 270, 'box', C.blue, 'AGGREGATOR', 'merge or majority vote'),
      blk('output', 1390, 270, 'check', C.magenta, 'OUTPUT', ''),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['split', 'left', 1]),
      conn('c2', ['split', 'right', 0], ['l1', 'left', 1], { color: C.blue }),
      conn('c3', ['split', 'right', 1], ['l2', 'left', 1], { color: C.blue }),
      conn('c4', ['split', 'right', 2], ['l3', 'left', 1], { color: C.blue }),
      conn('c5', ['l1', 'right', 1], ['agg', 'left', 0], { color: C.coral }),
      conn('c6', ['l2', 'right', 1], ['agg', 'left', 1], { color: C.coral }),
      conn('c7', ['l3', 'right', 1], ['agg', 'left', 2], { color: C.coral }),
      conn('c8', ['agg', 'right', 1], ['output', 'left', 1], { color: C.blue }),
    ],
  },

  {
    key: 'orchestrator-workers',
    name: 'Orchestrator – workers',
    category: 'Agent patterns',
    description:
      'A central orchestrator LLM breaks a complex task into subtasks at runtime, delegates them to worker LLMs, and a synthesizer combines their results.',
    blocks: [
      blk('input', 150, 270, 'arrow-right', C.gray, 'INPUT', 'complex task'),
      blk('orch', 430, 270, 'cpu', C.coral, 'ORCHESTRATOR', 'defines subtasks at runtime'),
      blk('w1', 770, 90, 'cpu', C.blue, 'WORKER LLM 1', ''),
      blk('w2', 770, 270, 'cpu', C.blue, 'WORKER LLM 2', ''),
      blk('w3', 770, 450, 'cpu', C.blue, 'WORKER LLM 3', ''),
      blk('synth', 1110, 270, 'layers', C.blue, 'SYNTHESIZER', 'combines worker results'),
      blk('output', 1390, 270, 'check', C.magenta, 'OUTPUT', ''),
      txt('note', 380, 380, 'subtasks decided per input, not hardcoded', C.gray, 300),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['orch', 'left', 1]),
      conn('c2', ['orch', 'right', 0], ['w1', 'left', 1], { color: C.coral }),
      conn('c3', ['orch', 'right', 1], ['w2', 'left', 1], { color: C.coral }),
      conn('c4', ['orch', 'right', 2], ['w3', 'left', 1], { color: C.coral }),
      conn('c5', ['w1', 'right', 1], ['synth', 'left', 0], { color: C.blue }),
      conn('c6', ['w2', 'right', 1], ['synth', 'left', 1], { color: C.blue }),
      conn('c7', ['w3', 'right', 1], ['synth', 'left', 2], { color: C.blue }),
      conn('c8', ['synth', 'right', 1], ['output', 'left', 1], { color: C.blue }),
    ],
  },

  {
    key: 'evaluator-optimizer',
    name: 'Evaluator – optimizer',
    category: 'Agent patterns',
    description:
      'A generator LLM produces a solution, an evaluator LLM grades it against explicit criteria, and feedback loops back into generation until the result passes.',
    blocks: [
      blk('input', 150, 170, 'arrow-right', C.gray, 'INPUT', 'task + quality criteria'),
      blk('gen', 430, 170, 'cpu', C.coral, 'GENERATOR', 'produces a solution'),
      blk('sol', 710, 170, 'file-text', C.cyan, 'CANDIDATE', 'solution draft'),
      blk('eval', 990, 170, 'cpu', C.coral, 'EVALUATOR', 'grades vs criteria'),
      blk('gate', 1270, 170, 'git-branch', C.yellow, 'PASS?', ''),
      blk('output', 1550, 170, 'check', C.magenta, 'OUTPUT', ''),
      blk('fb', 710, 390, 'corner-down-left', C.cyan, 'FEEDBACK', 'what to improve, why'),
      txt('yes', 1480, 140, 'yes', C.green, 50),
      txt('no', 1180, 320, 'no · revise', C.coral, 90),
    ],
    conns: [
      conn('c1', ['input', 'right', 1], ['gen', 'left', 1]),
      conn('c2', ['gen', 'right', 1], ['sol', 'left', 1], { color: C.coral }),
      conn('c3', ['sol', 'right', 1], ['eval', 'left', 1], { color: C.cyan }),
      conn('c4', ['eval', 'right', 1], ['gate', 'left', 1], { color: C.coral }),
      conn('c5', ['gate', 'right', 1], ['output', 'left', 1], { color: C.green }),
      conn('c6', ['gate', 'bottom', 1], ['fb', 'right', 1], { color: C.coral }),
      conn('c7', ['fb', 'left', 1], ['gen', 'bottom', 1], { route: 'racetrack', color: C.coral }),
    ],
  },
]

export function listTemplates() {
  return templates.map((t) => ({
    key: t.key,
    name: t.name,
    category: t.category,
    description: t.description,
    blockCount: t.blocks.length,
    connCount: t.conns.length,
  }))
}

export function getTemplate(key) {
  return templates.find((t) => t.key === key) || null
}
