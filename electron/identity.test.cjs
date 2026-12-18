const assert = require('node:assert/strict');
const test = require('node:test');
const workflow = require('../workflows/base_agent.json');

test('chat identity uses the connected model and stays separate from user input', () => {
  const [route] = workflow.connections['Jarvis Prompt'].main[0];
  const agent = workflow.nodes.find(node => node.name === route.node);
  const model = workflow.nodes.find(node =>
    workflow.connections[node.name]?.ai_languageModel?.[0].some(edge => edge.node === agent.name));
  const { text, options } = agent.parameters;
  assert.match(options.systemMessage, /You are Jarvis/);
  assert.ok(options.systemMessage.includes(`{{ $('${model.name}').params.model }}`));
  assert.doesNotMatch(options.systemMessage, /\$json|recentHistory/);
  assert.match(text, /\$json\.body\.prompt/);
  assert.doesNotMatch(text, /You are Jarvis/);
  assert.ok(!Object.values(workflow.connections).some(connection =>
    connection.ai_tool?.flat().some(edge => edge.node === agent.name)));
});
