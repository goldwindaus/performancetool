const express = require('express');
const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
const { requireAuth } = require('./auth');

const router = express.Router();
router.use(requireAuth);

const MODEL_ID = process.env.BEDROCK_MODEL_ID || 'anthropic.claude-haiku-4-5-20251001-v1:0';

function getClient() {
  const region = process.env.AWS_REGION || 'ap-southeast-2';
  const profile = process.env.AWS_PROFILE;
  // Use FromIni (shared credentials file + SSO) when a profile is set, otherwise
  // fall back to the default credential provider chain (IAM role, env vars, etc.)
  if (profile) {
    const { fromIni } = require('@aws-sdk/credential-providers');
    return new BedrockRuntimeClient({ region, credentials: fromIni({ profile }) });
  }
  return new BedrockRuntimeClient({ region });
}

// POST /api/llm/invoke
// Body: { prompt: string, response_json_schema: object }
router.post('/invoke', async (req, res) => {
  const { prompt, response_json_schema } = req.body;
  if (!prompt) return res.status(400).json({ error: 'prompt required' });

  const systemPrompt = response_json_schema
    ? `You must respond with valid JSON matching this schema: ${JSON.stringify(response_json_schema)}. No prose, no markdown, only JSON.`
    : 'Respond concisely.';

  const body = JSON.stringify({
    anthropic_version: 'bedrock-2023-05-31',
    max_tokens: 256,
    system: systemPrompt,
    messages: [{ role: 'user', content: prompt }],
  });

  try {
    const client = getClient();
    const command = new InvokeModelCommand({
      modelId: MODEL_ID,
      contentType: 'application/json',
      accept: 'application/json',
      body,
    });

    const response = await client.send(command);
    const parsed = JSON.parse(Buffer.from(response.body).toString('utf-8'));
    const text = parsed.content?.[0]?.text || '';

    if (response_json_schema) {
      try {
        res.json(JSON.parse(text));
      } catch {
        res.json({ ok: true, message: '' });
      }
    } else {
      res.json({ result: text });
    }
  } catch (e) {
    // Graceful fallback — LLM features degrade silently if Bedrock is unreachable
    console.error('Bedrock error:', e.message);
    res.json({ ok: true, message: '' });
  }
});

module.exports = router;
