const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const separator = '\n\n## Working rules\n';

function personality(markdown) {
  const sections = markdown.replaceAll('\r\n', '\n').trim().split(/^## /m);
  const level = /^Wit level = (plain|dry|playful)$/m.exec(sections.shift())?.[1];
  const parts = new Map(sections.map(section => {
    const [heading, ...lines] = section.split('\n');
    return [heading, lines.join('\n').trim()];
  }));
  if (!level || !parts.get('Character') || !parts.get(level)) throw Error('Invalid personality or wit level');
  const prompt = parts.get('Character') + '\n\n' + parts.get(level);
  if (/{{|}}/.test(prompt)) throw Error('Personality must be plain text without n8n expressions');
  return prompt;
}

function applyPersonality(workflow, style) {
  const agents = workflow.nodes.filter(node => ['AI Agent', 'General Chat'].includes(node.name));
  if (!agents.length) throw Error('No Jarvis agents found');
  for (const agent of agents) {
    const options = agent.parameters.options;
    const old = options.systemMessage;
    // Keep expressions and operational instructions from each deployed agent.
    const marker = old.includes(separator) ? separator
      : old.includes(' Answer the current message directly') ? ' Answer the current message directly'
      : '\n\nBefore calling search_gmail';
    const offset = old.indexOf(marker);
    if (offset < 0 || (!old.includes(separator) && !/^=?You are Jarvis,/.test(old))) {
      throw Error('Unrecognised system message on ' + agent.name);
    }
    const rules = old.slice(offset + (marker === separator ? separator.length : 0)).trimStart();
    options.systemMessage = (old.startsWith('=') ? '=' : '') + style + separator + rules;
  }
}

if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!!input !== !!output) throw Error('Supply both input and output paths, or neither');
  const file = input || path.join(root, 'workflows/base_agent.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const workflows = Array.isArray(data) ? data : [data];
  if (workflows.length !== 1) throw Error('Expected a single Jarvis workflow');
  applyPersonality(workflows[0], personality(fs.readFileSync(path.join(root, 'JARVIS_PERSONALITY.md'), 'utf8')));
  fs.writeFileSync(output || file, JSON.stringify(data, null, 2) + '\n', { flag: output ? 'wx' : 'w' });
}

module.exports = { personality, applyPersonality };
